using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;
using Allport_s_League_Scrambler.Services.Wallyball;
using Microsoft.EntityFrameworkCore;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

static class RotatingCoverageChecks
{
    public static async Task Run(DataContext db, int[] ids, DateOnly first, RatingWorker worker)
    {
        var league=new LeagueType { LeagueName="Coverage fixture", Format=LeagueFormat.RotatingPairs };
        db.Leagues.Add(league);
        await db.SaveChangesAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT WsrSportReview(LeagueId,Sport,Evidence) VALUES({league.ID},'Wallyball','Fixture')");
        var season=new RotatingPairsSeason();
        for(int p=0;p<4;p++)
        {
            season.Pairs.Add(new(p+1,"Pair "+p,ids[2*p],ids[2*p+1],true));
            season.ImportedRoster[p+1]=new("First","Second",ids[2*p],ids[2*p+1]);
        }
        Court AddCourt(DateOnly date,string status,bool imported)
        {
            var court=new Court {
                Number=1, Slot="19:00", SourceSheet=imported?"Verified scorecard":null,
                Seats=season.Pairs.Take(4).Select(p=>new Seat(p.Id,imported?null:p.First,imported?null:p.Second,"",p.Name)).ToArray(),
                Games=Enumerable.Range(1,6).Select(n=>new Game(21,10+n)).ToArray()
            };
            season.Weeks.Add(new Week {Date=date.ToString("yyyy-MM-dd"),Status=status,Target=21,Purpose="Seeding",Courts=[court]});
            return court;
        }
        var live=AddCourt(first,"Complete",false);
        live.Games[4]=new(15,21);
        live.Games[5]=new(16,21);
        live.Replacements=[new(ids[0],ids[8],2,2,"Substitute"),new(ids[0],null,3,3,"Absent without replacement")];
        var historical=AddCourt(first.AddDays(7),"Recorded",true);
        foreach(var id in ids.Take(8)) historical.MissedGames[id]=[];
        var unverified=AddCourt(first.AddDays(8),"Recorded",true);
        unverified.Games[0]=new(21,0);
        for (int offset=1;offset<=8;offset++)
            AddCourt(first.AddDays(-7*offset),"Recorded",true);
        var signedDate=first.AddDays(-7);
        db.PlayerSignIn.AddRange(ids.Take(8).Select(player=>new PlayerSignIn {
            LeagueId=league.ID,PlayerId=player,DateTime=signedDate.ToDateTime(new(19,0)),LockedSignIn=true
        }));
        await db.SaveChangesAsync();
        var later=first.AddDays(9);
        var missingIdentity=AddCourt(later,"Complete",false);
        missingIdentity.Seats[0]=missingIdentity.Seats[0] with {First=null};
        string standings=RatingWorker.Serialize(season.Standings());
        await RotatingPairsStore.Append(db,league.ID,1,1,new PairsCommand{Action="source-import"},season);
        var evidence=await RatingWorker.Read(db,later);
        var games=evidence.Games.Where(g=>g.Event.Id=="league/"+league.ID && g.Event.Format=="Rotating Pairs").ToArray();
        var eligible=games.Where(g=>g.Eligible).ToArray();
        void Check(bool ok,string message) { if(!ok) throw new Exception(message); }
        Check(games.Length==72 && eligible.Length==72 && eligible.Select(g=>g.Id).Distinct().Count()==72,
            "Eleven complete dates plus a twelfth with a missing saved seat must include all six games per date once");
        Check(eligible.Count(g=>g.Date!=later && g.A.Concat(g.B).Contains(ids[1]))==66 &&
            season.Standings().Single(s=>s.Id==1).Games==72,
            "Every one of the pair's first 66 scores must contribute to the unaffected member");
        int[][] leftSeats=[[0,1,2,3],[0,1,4,5],[0,1,6,7]];
        foreach(var g in eligible)
        {
            var n=int.Parse(g.Id.Split('/')[^1]);
            var left=leftSeats[(n-1)/2].Select(i=>ids[i]).ToHashSet();
            var right=ids.Take(8).Except(left).ToHashSet();
            if(g.Date==first && n==2) {left.Remove(ids[0]);left.Add(ids[8]);}
            if(g.Date==first && n==3) left.Remove(ids[0]);
            bool rightWon=g.Date==first && n>=5;
            var rightScore=g.Date==first.AddDays(8) && n==1 ? 0 : 10+n;
            Check(left.SetEquals(g.A) && right.SetEquals(g.B) &&
                g.ScoreA==(rightWon?10+n:21) && g.ScoreB==(rightWon?21:rightScore),
                "Unexpected actual sides or scores at "+g.Id);
        }
        Check(games.Where(g=>g.Date==first.AddDays(8)).All(g=>g.Participation.Source==RatingParticipation.Inferred) &&
            games.Where(g=>g.Date==first.AddDays(7) || g.Date==signedDate).All(g=>g.Participation.Source==RatingParticipation.Attendance) &&
            games.Where(g=>g.Date==first).All(g=>g.Participation.Source==RatingParticipation.Lineup) &&
            games.Single(g=>g.Date==first && g.Id.EndsWith("/2")).Participation.VerifiedSubstitute &&
            games.Single(g=>g.Date==first && g.Id.EndsWith("/3")).Participation.VacantPositions==1,
            "Preserve recorded lineups, court/date attendance, inferred names, replacement and confirmed vacancy");
        var fit=SkillModels.Fit(eligible,evidence.Cutoff,new());
        var laterOnly=SkillModels.Fit(eligible.Where(g=>g.Date!=first),evidence.Cutoff,new());
        Check(fit.Predictions.Count==72 && laterOnly.Predictions.Count==66 &&
            fit.Current[ids[1]][^1].Rating!=laterOnly.Current[ids[1]][^1].Rating &&
            fit.Career[ids[1]][^1].Rating!=laterOnly.Career[ids[1]][^1].Rating,
            "Including a verified six-game, four-win rotation must change both independent fits");
        var (_,unchanged)=await RotatingPairsStore.Read(db,league.ID);
        Check(standings==RatingWorker.Serialize(unchanged.Standings()),"Rating extraction changed official scoring");

        Check(games.Where(g=>g.Date==later).All(g=>g.Participation.Source==RatingParticipation.Inferred) &&
            season.Appearance(season.Weeks[^1],missingIdentity,ids[0],0)==null,
            "Inferred rating evidence must leave the original attendance unknown");
        void Attendance(int[] missed) => RotatingPairsOperations.Apply(season,new PairsCommand
        {
            Action="scores",Date=later.ToString("yyyy-MM-dd"),
            Scores=[new(missingIdentity.Number,missingIdentity.Slot,missingIdentity.Games,
                UnlinkedAttendance:new() { ["1/first"]=missed })]
        },new() { [ids[0]]=true });
        Attendance([6]);
        Check(missingIdentity.Seats[0].First==null && missingIdentity.AttendanceMembers["1/first"]==ids[0] &&
            season.Appearance(season.Weeks[^1],missingIdentity,ids[0],0)==true &&
            season.Appearance(season.Weeks[^1],missingIdentity,ids[0],5)==false,
            "Review must identify the scored seat while preserving the original assignment and distinguishing missed games");
        await RotatingPairsStore.Append(db,league.ID,1,2,new PairsCommand{Action="scores"},season);
        var reviewed=await RatingWorker.Read(db,later);
        var reviewedGames=reviewed.Games.Where(g=>g.Event.Id=="league/"+league.ID && g.Date==later).ToArray();
        Check(reviewedGames.Count(g=>g.Eligible)==5 && reviewedGames.Last().Issues.Contains("Substitute identity unverified"),
            "Five confirmed appearances must qualify. An unidentified replacement in game 6 must remain excluded");
        string reviewedCourt = $"pairs/{league.ID}/{later:yyyy-MM-dd}/%";
        async Task<int> PublishedCourt() => await db.Database.SqlQuery<int>($@"SELECT COUNT(*) AS Value FROM dbo.WsrGame g
            JOIN dbo.WsrPublication p ON p.PublishedRun=g.RunId WHERE p.Id=1 AND g.SourceId LIKE {reviewedCourt}").SingleAsync();
        await worker.Check(default);
        Check(await PublishedCourt()==5,"The background worker must publish the attendance correction automatically");
        Attendance(null);
        Check(season.Appearance(season.Weeks[^1],missingIdentity,ids[0],0)==null &&
            !missingIdentity.AttendanceMembers.ContainsKey("1/first"),"Clearing the review must restore unknown participation");
        await RotatingPairsStore.Append(db,league.ID,1,3,new PairsCommand{Action="scores"},season);
        await worker.Check(default);
        Check(await PublishedCourt()==6,"The background worker must restore inferred participation when attendance is cleared");
        Check(standings==RatingWorker.Serialize(season.Standings()),"Attendance review changed official scoring");

        var correction=first.AddDays(10);
        var invalid=AddCourt(correction,"Recorded",true);
        invalid.Games[0]=new(21,null);
        invalid.Games[1]=new(21,0,"Forfeit");
        invalid.Games[2]=new(20,19);
        invalid.Replacements=[new(ids[0],ids[8],4,4,"Conflicting records"),new(ids[0],ids[9],4,4,"Conflicting records")];
        invalid.MissedGames[ids[0]]=[5];
        AddCourt(first.AddDays(11),"Cancelled",false);
        var ambiguous=AddCourt(first.AddDays(12),"Complete",false);
        ambiguous.Seats[0]=ambiguous.Seats[0] with {First=null};
        season.Pairs[0]=season.Pairs[0] with {First=ids[8]};
        season.FormerMembers[1]=[ids[0]];
        var changed=AddCourt(first.AddDays(13),"Complete",false);
        season.Pairs.Add(new(9,"Unlinked registration",ids[6],null,true));
        var unlinked=AddCourt(first.AddDays(14),"Recorded",true);
        unlinked.Seats[3]=new(9,null,null,"","Unlinked registration");
        changed.Games[0]=new(21,0);
        var duplicated=AddCourt(first.AddDays(14),"Recorded",true);
        duplicated.Seats[3]=unlinked.Seats[3];
        // The same shared player can play another pair in the later slot, but not simultaneously.
        season.Pairs.Add(new(5,"Shared membership",ids[1],ids[9],true));
        var shared=AddCourt(first.AddDays(13),"Complete",false);
        shared.Seats[0]=new Seat(5,ids[1],ids[9],"","Shared membership");
        shared.Number=2;
        shared.Slot="20:30";
        // Use a different set of registered seats for the second court.
        var others=Enumerable.Range(1,6).Select(i=>new Player {FirstName="Coverage",LastName="Secondary "+i}).ToArray();
        db.Players.AddRange(others);await db.SaveChangesAsync();
        for (int i=0;i<3;i++)
        {
            var pair=new Pair(6+i,"Secondary "+i,others[2*i].Id,others[2*i+1].Id,true);
            season.Pairs.Add(pair);
            shared.Seats[i+1]=new(pair.Id,pair.First,pair.Second,"",pair.Name);
        }
        await RotatingPairsStore.Append(db,league.ID,1,4,new PairsCommand{Action="scores"},season);
        var cutoff=first.AddDays(14);
        async Task<RatingGame[]> ReadGames() => (await RatingWorker.Read(db,cutoff)).Games.Where(g=>g.Event.Id=="league/"+league.ID).ToArray();
        var withCorrections=await ReadGames();
        RatingGame On(int offset,int number) => withCorrections.Single(g=>g.Date==first.AddDays(offset) && g.Id.EndsWith($"/{number}"));
        Check(On(10,1).Issues.Contains("Missing scores") && On(10,2).Issues.Contains("Forfeit or standings award") &&
            On(10,3).Issues.Contains("Incomplete rotating pairs game") && On(10,4).Issues.Contains("Conflicting Rotating Pairs attendance") &&
            On(10,5).Issues.Contains("Substitute identity unverified") && On(10,6).Eligible,
            "Incomplete, awarded, contradictory and unknown substitute games remain excluded");
        Check(withCorrections.Where(g=>g.Date==first.AddDays(11)).All(g=>g.Issues.Contains("Unpublished or replaced court")) &&
            withCorrections.Where(g=>g.Date==first.AddDays(12)).All(g=>g.Issues.Contains("Historical pair membership unresolved")),
            "Cancelled courts and blank seats for changed memberships must remain excluded");
        Check(withCorrections.Count(g=>g.Date==first.AddDays(14))==6 && On(14,1).Issues.Contains("Unlinked player"),
            "Duplicate sources count once and missing permanent profiles cannot qualify");
        Check(withCorrections.Count(g=>g.Date==first.AddDays(13) && g.Eligible)==12 &&
            withCorrections.Any(g=>g.Date==first.AddDays(13) && g.ScoreB==0 && g.A.Concat(g.B).Contains(ids[8])) &&
            withCorrections.Any(g=>g.Date==signedDate && g.A.Concat(g.B).Contains(ids[0])),
            "Separate slots and archived identities must be respected after a roster change");

        shared.Slot="19:00";
        invalid.Games[0]=new(21,0);
        await RotatingPairsStore.Append(db,league.ID,1,5,new PairsCommand{Action="scores"},season);
        var after=await ReadGames();
        Check(after.Count(g=>g.Date==first.AddDays(13) && g.Issues.Contains("Overlapping Rotating Pairs appearances"))==12 &&
            after.Single(g=>g.Id==On(10,1).Id) is {Eligible:true,ScoreB:0} &&
            after.Select(g=>g.Id).Distinct().Count()==after.Length,
            "A real overlap must be excluded and a corrected zero-score game must reuse its source ID");
        Console.WriteLine("PASS 66-game rotating history, inference, dated attendance, substitutes, changed/shared pairs, exclusions, source deduplication and both rating models");
    }
}
