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
                Seats=season.Pairs.Select(p=>new Seat(p.Id,imported?null:p.First,imported?null:p.Second,"",p.Name)).ToArray(),
                Games=Enumerable.Range(1,6).Select(n=>new Game(21,10+n)).ToArray()
            };
            season.Weeks.Add(new Week {Date=date.ToString("yyyy-MM-dd"),Status=status,Target=21,Purpose="Seeding",Courts=[court]});
            return court;
        }
        var live=AddCourt(first,"Published",false);
        live.Games[4]=new(15,21);
        live.Games[5]=new(16,21);
        live.Replacements=[new(ids[0],ids[8],2,2,"Substitute"),new(ids[0],null,3,3,"Absent without replacement")];
        var historical=AddCourt(first.AddDays(7),"Recorded",true);
        foreach(var id in ids.Take(8)) historical.MissedGames[id]=[];
        historical.Games[5]=new(21,null);
        var unverified=AddCourt(first.AddDays(8),"Recorded",true);
        unverified.Games[5]=null;
        var later=first.AddDays(9);
        var missingIdentity=AddCourt(later,"Complete",false);
        missingIdentity.Seats[0]=missingIdentity.Seats[0] with {First=null};
        string standings=RatingWorker.Serialize(season.Standings());
        await RotatingPairsStore.Append(db,league.ID,1,1,new PairsCommand{Action="source-import"},season);
        var evidence=await RatingWorker.Read(db,later);
        var games=evidence.Games.Where(g=>g.Event.Id=="league/"+league.ID && g.Event.Format=="Rotating Pairs").ToArray();
        var eligible=games.Where(g=>g.Eligible).ToArray();
        void Check(bool ok,string message) { if(!ok) throw new Exception(message); }
        Check(games.Length==24 && eligible.Length==11,"Expected 6 live and 5 historical scores");
        int[][] leftSeats=[[0,1,2,3],[0,1,4,5],[0,1,6,7]];
        foreach(var g in eligible)
        {
            var n=int.Parse(g.Id.Split('/')[^1]);
            var left=leftSeats[(n-1)/2].Select(i=>ids[i]).ToHashSet();
            var right=ids.Take(8).Except(left).ToHashSet();
            if(g.Date==first && n==2) {left.Remove(ids[0]);left.Add(ids[8]);}
            if(g.Date==first && n==3) left.Remove(ids[0]);
            bool rightWon=g.Date==first && n>=5;
            Check(left.SetEquals(g.A) && right.SetEquals(g.B) &&
                g.ScoreA==(rightWon?10+n:21) && g.ScoreB==(rightWon?21:10+n),
                "Unexpected actual sides or scores at "+g.Id);
        }
        Check(games.Where(g=>g.Date==first.AddDays(8)).All(g=>g.Issues.Contains("Unknown participation")),
            "Historical linked roster treated as attendance");
        Check(games.Single(g=>g.Date==first.AddDays(7) && g.Id.EndsWith("/6")).Issues.Contains("Missing scores"),
            "Incomplete sixth score");
        var fit=SkillModels.Fit(eligible,evidence.Cutoff,new());
        var laterOnly=SkillModels.Fit(eligible.Where(g=>g.Date!=first),evidence.Cutoff,new());
        Check(fit.Predictions.Count==11 && laterOnly.Predictions.Count==5 &&
            fit.Current[ids[1]][^1].Rating!=laterOnly.Current[ids[1]][^1].Rating &&
            fit.Career[ids[1]][^1].Rating!=laterOnly.Career[ids[1]][^1].Rating,
            "Including a verified six-game, four-win rotation must change both independent fits");
        var (_,unchanged)=await RotatingPairsStore.Read(db,league.ID);
        Check(standings==RatingWorker.Serialize(unchanged.Standings()),"Rating extraction changed official scoring");

        Check(games.Where(g=>g.Date==later).All(g=>g.Issues.Contains("Unlinked player")) &&
            season.Appearance(season.Weeks[^1],missingIdentity,ids[0],0)==null,
            "A linked registration alone must not fill a scored seat or create an appearance");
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
        Check(reviewedGames.Count(g=>g.Eligible)==5 && reviewedGames.Last().Issues.Contains("Unknown participation"),
            "Five confirmed appearances must qualify. An unidentified replacement in game 6 must remain excluded");
        string reviewedCourt = $"pairs/{league.ID}/{later:yyyy-MM-dd}/%";
        async Task<int> PublishedCourt() => await db.Database.SqlQuery<int>($@"SELECT COUNT(*) AS Value FROM dbo.WsrGame g
            JOIN dbo.WsrPublication p ON p.PublishedRun=g.RunId WHERE p.Id=1 AND g.SourceId LIKE {reviewedCourt}").SingleAsync();
        await worker.Check(default);
        Check(await PublishedCourt()==5,"The background worker must publish the five newly verified games automatically");
        Attendance(null);
        Check(season.Appearance(season.Weeks[^1],missingIdentity,ids[0],0)==null &&
            !missingIdentity.AttendanceMembers.ContainsKey("1/first"),"Clearing the review must restore unknown participation");
        await RotatingPairsStore.Append(db,league.ID,1,3,new PairsCommand{Action="scores"},season);
        await worker.Check(default);
        Check(await PublishedCourt()==0,"The background worker must remove games when confirmed attendance is cleared");
        Check(standings==RatingWorker.Serialize(season.Standings()),"Attendance review changed official scoring");
        Console.WriteLine("PASS rotating coverage across dates, six game slots, reviewed attendance, absent seats, substitute attribution, both models and official standings");
    }
}
