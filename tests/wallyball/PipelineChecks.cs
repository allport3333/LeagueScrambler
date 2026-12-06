using System.Security.Claims;
using System.Text.Json;
using Allport_s_League_Scrambler.Controllers;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Pickup;
using Allport_s_League_Scrambler.Services;
using Allport_s_League_Scrambler.Services.Wallyball;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

static class PipelineChecks
{
    sealed class StageLog:ILogger<RatingWorker>
    {
        public Action Preparing;
        public IDisposable BeginScope<T>(T state) where T:notnull => null;
        public bool IsEnabled(LogLevel level)=>true;
        public void Log<T>(LogLevel level,EventId id,T state,Exception error,Func<T,Exception,string> text)
        { if(id.Id==3101) Preparing?.Invoke(); }
    }
    public static async Task Run(bool browserInitial=false)
    {
        string catalog="LeagueHubWsrFixture_"+Guid.NewGuid().ToString("N");
        var cn=new SqlConnectionStringBuilder {DataSource="lpc:localhost",InitialCatalog=catalog,IntegratedSecurity=true,
            TrustServerCertificate=true,Pooling=false,ApplicationName="WSR isolated regression"};
        Environment.SetEnvironmentVariable("LEAGUESCRAMBLER_DB_CONNECTION",cn.ConnectionString);
        await using var db=new DataContext();
        if(await db.Database.CanConnectAsync()) throw new Exception("Fixture collision.");
        try
        {
            await db.Database.EnsureCreatedAsync();
            if(await db.Database.SqlQuery<string>($"SELECT DB_NAME() Value").SingleAsync()!=catalog) throw new Exception("Fixture database mismatch");
            foreach(var file in new[]{"tools/pickup/015-HistoricalSeason.sql","tools/wallyball-standings/001-rating-publication.sql"})
                await db.Database.ExecuteSqlRawAsync(await File.ReadAllTextAsync(file));
            await db.Database.ExecuteSqlRawAsync("CREATE TABLE dbo.RotatingPairsRevision(LeagueId int,Revision int,ActorId int,ChangedUtc datetime2 default sysutcdatetime(),Action varchar(24),Reason nvarchar(400),Season varbinary(max),PRIMARY KEY(LeagueId,Revision))");
            await db.Database.ExecuteSqlRawAsync(await File.ReadAllTextAsync("tools/wallyball-standings/002-rating-source-revisions.sql"));
            var now=DateOnly.FromDateTime(DateTime.Today);var day=now.AddDays(-14);
            var people=Enumerable.Range(1,10).Select(i=>new Player{FirstName="Fixture",LastName="Player "+i,Gender="Male"}).ToArray();
            db.Players.AddRange(people);
            var organizer=new User{Email="fixture@example.invalid",CreatedAt=DateTime.UtcNow,LastLogin=DateTime.UtcNow};
            db.Users.Add(organizer);
            db.Set<EventType>().Add(new EventType{Name="League"});await db.SaveChangesAsync();
            var league=new LeagueType{LeagueName="Synthetic combined",Format=LeagueFormat.TeamPlayAndKingQueen};
            var pairs=new LeagueType{LeagueName="Synthetic pairs",Format=LeagueFormat.RotatingPairs};
            db.Leagues.AddRange(league,pairs);await db.SaveChangesAsync();
            var ids=people.Select(p=>p.Id).ToArray();
            var teams=Enumerable.Range(0,2).Select(i=>new KingQueenTeam {LeagueID=league.ID,ScrambleNumber=1,DateOfTeam=day.ToDateTime(TimeOnly.MinValue),
                ScrambleWithScoresToBeSaved=true,KingQueenPlayers=ids.Skip(i*2).Take(2).Select(id=>new KingQueenPlayer{PlayerId=id}).ToList(),
                KingQueenRoundScores=[new(){RoundId=1,RoundScore=i==0?21:0,RoundWon=i==0},new(){RoundId=2,RoundScore=i==0?13:21,RoundWon=i==1}]}).ToArray();
            db.KingQueenTeam.AddRange(teams);
            var session=new PickupSession{Id=Guid.NewGuid(),OrganizerId=organizer.UserId,Name="Dated game",Sport="Wallyball",LocalDate=day,State=SessionState.Completed,
                StartsUtc=DateTimeOffset.UtcNow.AddDays(-14),EndsUtc=DateTimeOffset.UtcNow.AddDays(-14).AddHours(2)};
            db.PickupSessions.Add(session);
            var board=new PickupController.GameBoard([ids.Take(2).Select(Participant).ToArray(),ids.Skip(2).Take(2).Select(Participant).ToArray()],[],1,null);
            static PickupController.Participant Participant(int id)=>new(Guid.NewGuid(),id,"Saved player","Male");
            var set=new PickupGameSet{Id=Guid.NewGuid(),SessionId=session.Id,Number=1,Version=1,CreatedUtc=DateTimeOffset.UtcNow,
                IsActive=true,BoardJson=JsonSerializer.Serialize(board),ScoresJson=JsonSerializer.Serialize(new[]{new PickupController.GameScore(1,1,21,9)})};
            db.PickupGameSets.Add(set);await db.SaveChangesAsync();
            var log=new StageLog();var worker=new RatingWorker(log,new ConfigurationBuilder().Build());
            var admin=new WallyballStandingsController(worker){ControllerContext=new ControllerContext{HttpContext=new DefaultHttpContext{
                User=new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier,"1"),new Claim(ClaimTypes.Role,"Admin")],"fixture"))}}};
            async Task<long> Published()=>await db.Database.SqlQuery<long>($"SELECT COALESCE(PublishedRun,CONVERT(bigint,0)) Value FROM WsrPublication WHERE Id=1").SingleAsync();
            async Task<int> Games(long run)=>await db.Database.SqlQuery<int>($"SELECT COUNT(*) Value FROM WsrGame WHERE RunId={run}").SingleAsync();
            async Task Poll()=>await worker.Check(default);
            void Test(bool ok,string what){if(!ok)throw new Exception(what);Console.WriteLine("PASS "+what);}
            await Poll();Test(await Published()==0,"no unrequested initial calculation");
            if (browserInitial)
            {
                db.UserRoles.AddRange(new UserRoles{RoleName="admin"},new UserRoles{RoleName="manager"},new UserRoles{RoleName="player"});
                await db.SaveChangesAsync();
                var launch=new System.Diagnostics.ProcessStartInfo("node"){UseShellExecute=false};
                launch.ArgumentList.Add("tests/functional/scripts/wallyball-initial.cjs");
                launch.ArgumentList.Add(catalog);
                using var browser=System.Diagnostics.Process.Start(launch);
                await browser.WaitForExitAsync();
                Test(browser.ExitCode==0 && await Games(await Published())==2,"browser initialized and published both models on an empty installation");
                return;
            }
            await admin.Initial(new(true));await Poll();
            long first=await Published(); Test(first>0 && await Games(first)==2,"initial calculation includes Pickup and KQ, excludes ambiguous zero");
            int reviews=await db.Database.SqlQuery<int>($"SELECT COUNT(*) Value FROM WsrSportReview").SingleAsync();
            Test(reviews==2,"initial sport confirmation limited to existing events");
            teams[0].KingQueenPlayers[0].isSubScore=true;
            var otherDate=new KingQueenTeam{LeagueID=league.ID,ScrambleNumber=1,DateOfTeam=day.AddDays(-1).ToDateTime(TimeOnly.MinValue),
                ScrambleWithScoresToBeSaved=false};
            db.KingQueenTeam.Add(otherDate);
            await db.SaveChangesAsync();await Poll();Test(await Games(await Published())==1,"uncorroborated substitute seat is excluded");
            foreach(int id in ids.Take(4)) db.PlayerSignIn.Add(new(){PlayerId=id,LeagueId=league.ID,DateTime=day.ToDateTime(TimeOnly.MinValue)});
            await db.SaveChangesAsync();await Poll();Test(await Games(await Published())==3,"verified K/Q substitute and 21–0 survive an empty draw on another date");
            await using(var conflictingDate=await db.Database.BeginTransactionAsync())
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO KingQueenPlayer(KingQueenTeamId,PlayerId,isSubScore) VALUES({otherDate.Id},{ids[0]},0)");
                var check=await RatingWorker.Read(db,now);
                Test(!check.Games.Any(g=>g.Eligible && g.Event.Format=="King Queen"),
                    "two populated dates sharing a draw number cannot establish a single lineup");
                await conflictingDate.RollbackAsync();
            }
            var stable=await Published();db.Players.Add(new(){FirstName="New",LastName="Unplayed",Gender="Unspecified"});await db.SaveChangesAsync();await Poll();
            Test(await Published()==stable,"new unplayed identity leaves publication and model fits intact");

            // A committed import is represented by its latest revision. Scheduled pair members are separate from actual players.
            var season=new RotatingPairsSeason();
            season.Pairs.AddRange(Enumerable.Range(0,4).Select(i=>new Pair(i+1,"Pair "+i,ids[i*2],ids[i*2+1],true)));
            var court=new Court{Number=1,Slot="18:00",Seats=Enumerable.Range(0,4).Select(i=>new Seat(i+1,ids[i*2],ids[i*2+1],"","Pair")).ToArray(),
                Games=[new Game(21,12),null,null,null,null,null],Replacements=[new(ids[0],ids[8],1,1,"Verified substitute")]};
            var week=new Week{Date=day.ToString("yyyy-MM-dd"),Purpose="Seeding",Status="Complete",Target=21,Courts=[court]};
            season.Weeks.Add(week);
            async Task Import(int revision)=>await RotatingPairsStore.Append(db,pairs.ID,1,revision,new PairsCommand{Action="source-import",Reason="Fixture"},season);
            await Import(1);await Poll();var imported=await Published();Test(await Games(imported)==4,"verified historical scorecard import");
            async Task<int[]> Lineup(long run)=> (await db.Database.SqlQuery<int>($@"SELECT p.PlayerId Value FROM WsrGamePlayer p JOIN WsrGame g ON g.RunId=p.RunId AND g.SourceId=p.SourceId
                WHERE g.Format='Rotating Pairs' AND g.RunId={run}").ToListAsync()).ToArray();
            var lineup=await Lineup(imported);Test(lineup.Contains(ids[8])&&!lineup.Contains(ids[0]),"only identified substitute gets credit");
            court.Replacements=[new(ids[0],ids[9],1,1,"Corrected substitute")];await Import(2);await Poll();
            lineup=await Lineup(await Published());Test(lineup.Contains(ids[9])&&!lineup.Contains(ids[8]),"corrected identity replaces earlier evidence");
            court.Replacements=[new(ids[0],ids[4],1,1,"Split",true)];await Import(3);await Poll();
            lineup=await Lineup(await Published());Test(lineup.Length==7 && lineup.Distinct().Count()==7 && !lineup.Contains(ids[0]),"split substitute appears on one side only");

            async Task<int> Publications()=>await db.Database.SqlQuery<int>($"SELECT COUNT(*) Value FROM WsrRun WHERE State='Published'").SingleAsync();
            var beforeBatch=await Publications();
            foreach(int revisedScore in new[]{14,16,17}) {
                teams[0].KingQueenRoundScores[1].RoundScore=revisedScore;
                await db.SaveChangesAsync();
            }
            await Poll();await Poll();
            var batch=await Published();
            Test(await Publications()==beforeBatch+1 && await Games(batch)==4 &&
                await db.Database.SqlQuery<int>($"SELECT COUNT(*) Value FROM WsrGame WHERE RunId={batch} AND Format='King Queen' AND JSON_VALUE(Document,'$.scoreA')='17'").SingleAsync()==1,
                "three committed score saves produce one refreshed snapshot with the final score");

            var before=await Published();set.IsActive=false;await db.SaveChangesAsync();
            // Pause on the worker's normal operational log after its source read.
            using var started=new ManualResetEventSlim();using var release=new ManualResetEventSlim();
            log.Preparing=()=>{started.Set();if(!release.Wait(TimeSpan.FromSeconds(15)))throw new TimeoutException();};
            var job=Task.Run(Poll);
            try
            {
                Test(started.Wait(TimeSpan.FromSeconds(10)),"worker processing");
                var processing=await admin.Status() as OkObjectResult;
                var status=JsonSerializer.Serialize(processing.Value,RatingWorker.Json);
                Test(status.Contains("Calculating") && (await admin.Players(before)) is OkObjectResult,"administrator can read earlier standings during calculation");
                await worker.Check(default);Test(await Published()==before,"second worker leaves pending publication intact");
                teams[0].KingQueenRoundScores[1].RoundScore=15;await db.SaveChangesAsync();
            }
            finally{release.Set();await job;log.Preparing=null;}
            Test(await Published()==before && await db.Database.SqlQuery<int>($"SELECT COUNT(*) Value FROM WsrRun WHERE State='Stale'").SingleAsync()>0,"stale fit rejected");
            await Poll();Test(await Games(await Published())==3,"changed game replaces previous contribution and deleted Pickup is excluded");
            var prior=await Published();set.IsActive=true;await db.SaveChangesAsync();
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.WsrGame WITH NOCHECK ADD CONSTRAINT CK_ForcedFixtureFailure CHECK(Played<'19000101')");
            try {await Poll();throw new Exception("Expected SQL failure");}catch(SqlException){}
            Test(await Published()==prior && await Games(prior)==3,"failed SQL publication preserves previous snapshot");
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.WsrGame DROP CONSTRAINT CK_ForcedFixtureFailure;UPDATE dbo.WsrPublication SET RetryAfterUtc=DATEADD(second,-1,SYSUTCDATETIME())");
            var restarted=new RatingWorker(log,new ConfigurationBuilder().Build());
            await restarted.Check(default);var restored=await Published();Test(restored>prior && await Games(restored)==4,"durable retry and exactly-once restoration after worker restart");
            await restarted.Check(default);Test(await Published()==restored,"idempotent clean checkpoint");
            await admin.Recalculate(restored);
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.WsrGame WITH NOCHECK ADD CONSTRAINT CK_ForcedFixtureFailure CHECK(Played<'19000101')");
            try {await Poll();throw new Exception("Expected requested recalculation to fail");}catch(SqlException){}
            Test(await Published()==restored && await db.Database.SqlQuery<bool>($"SELECT Pending AS Value FROM dbo.WsrPublication WHERE Id=1").SingleAsync(),
                "Failed manual recalculation preserves the current publication and keeps the request queued");
            await db.Database.ExecuteSqlRawAsync("ALTER TABLE dbo.WsrGame DROP CONSTRAINT CK_ForcedFixtureFailure;UPDATE dbo.WsrPublication SET RetryAfterUtc=DATEADD(second,-1,SYSUTCDATETIME())");
            await restarted.Check(default);
            Test(await Published()>restored && await Games(await Published())==4,"Manual recalculation retries and publishes even when its source evidence is unchanged");
            var fixedTeams=new[]{new LeagueTeam{LeagueID=league.ID,TeamName="Home"},new LeagueTeam{LeagueID=league.ID,TeamName="Away"}};
            db.LeagueTeam.AddRange(fixedTeams);await db.SaveChangesAsync();
            for(int side=0;side<2;side++)
                db.LeagueTeamScore.Add(new(){LeagueTeamId=fixedTeams[side].Id,OpponentsLeagueTeamId=fixedTeams[1-side].Id,
                    GameNumber=1,TeamScore=side==0?21:15,WonGame=side==0,Date=day.ToDateTime(TimeOnly.MinValue)});
            await db.SaveChangesAsync();await Poll();
            long coverage=await Published();
            Test(await Games(coverage)==4 && await db.Database.SqlQuery<string>($"SELECT TriggerSource Value FROM WsrRun WHERE Id={coverage}").SingleAsync()=="Coverage refresh",
                "new regular league score without actual lineup refreshes coverage and reuses both fits");
            var ladder=new LeagueType{LeagueName="Synthetic ladder",Format=LeagueFormat.IndividualLadder};
            db.Leagues.Add(ladder);await db.SaveChangesAsync();
            var ladderWeek=new LadderWeek{LeagueId=ladder.ID,WeekNumber=1,GameDate=day,Version=Guid.NewGuid(),TimeZone="America/New_York",
                Rules=JsonSerializer.Serialize(new LadderLeagueController.Rules(1))};
            db.LadderWeeks.Add(ladderWeek);await db.SaveChangesAsync();
            for(int j=0;j<4;j++) db.LadderWeekSlots.Add(new(){WeekId=ladderWeek.Id,PlayerId=ids[j],PlayingPlayerId=j==0?ids[9]:ids[j],SubPlaying=j==0,Court=1,Seat=j+1});
            db.LadderGames.Add(new(){WeekId=ladderWeek.Id,Court=1,Number=1,TeamIds=JsonSerializer.Serialize(new LadderCompetition.Game(ids[..2],ids[2..4])),FirstScore=15,SecondScore=10});
            await db.SaveChangesAsync();await Poll();Test(await Games(await Published())==4,"future event with unconfirmed sport excluded");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT WsrSportReview(LeagueId,Sport,Evidence) VALUES({ladder.ID},'Wallyball','Fixture sport review')");
            await Poll();Test(await Games(await Published())==5,"sport review includes verified Ladder game automatically");
            var eventType=new EventType{Name="Tournament"};db.Add(eventType);await db.SaveChangesAsync();
            var tournament=new LeagueType{LeagueName="Synthetic tournament",EventTypeId=eventType.ID};db.Add(tournament);await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT WsrSportReview(LeagueId,Sport,Evidence) VALUES({tournament.ID},'Wallyball','Fixture sport review')");
            var round=new TournamentRound{LeagueId=tournament.ID,ScrambleNumber=1,RoundNumber=1,GamesPerMatchup=1};
            db.TournamentRounds.Add(round);
            for(int j=0;j<2;j++)db.KingQueenTeam.Add(new(){LeagueID=tournament.ID,ScrambleNumber=1,DateOfTeam=day.ToDateTime(TimeOnly.MinValue),
                ScrambleWithScoresToBeSaved=true,KingQueenPlayers=ids.Skip(2*j).Take(2).Select(id=>new KingQueenPlayer{PlayerId=id}).ToList(),
                KingQueenRoundScores=[new(){RoundId=1,RoundScore=j==0?21:16,RoundWon=j==0}]});
            await db.SaveChangesAsync();await Poll();Test(await Games(await Published())==6,"verified tournament scores added once");
            round.VoidedAtUtc=DateTime.UtcNow;await db.SaveChangesAsync();await Poll();Test(await Games(await Published())==5,"voided tournament excluded");
            var originalBoard=set.BoardJson;
            set.BoardJson="{}";await db.SaveChangesAsync();await Poll();Test(await Games(await Published())==4,"incomplete saved board is reported without blocking other games");
            set.BoardJson=originalBoard;await db.SaveChangesAsync();await Poll();
            organizer.Email="changed@example.invalid";await db.SaveChangesAsync();var checkpoint=await Published();
            await Poll();Test(await Published()==checkpoint,"unrelated account change does not schedule a fit");
            await GenderStandingsChecks.Run(db,admin);
            await RotatingCoverageChecks.Run(db,ids,day,worker);
            await KingQueenPriorityChecks.Run(db,ids);
            await Poll();
            var current=await Published();
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE WsrRun SET Parameters=JSON_MODIFY(Parameters,'$.sourceVersion',NULL) WHERE Id={current}");
            await Poll();
            var refreshed=await Published();
            Test(refreshed>current && await db.Database.SqlQuery<string>($@"SELECT JSON_VALUE(Parameters,'$.sourceVersion') Value
                FROM WsrRun WHERE Id={refreshed}").SingleAsync()==RatingWorker.SourceVersion,
                "A source policy change republishes both models without a score edit or manual recalculation");

        }
        finally
        {
            if(db.Database.GetDbConnection().Database!=catalog)throw new Exception("Unexpected cleanup target");
            await db.Database.EnsureDeletedAsync();
        }
    }
}
