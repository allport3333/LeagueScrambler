using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Microsoft.EntityFrameworkCore;

static class KingQueenPriorityChecks
{
    public static async Task Run(DataContext db, int[] members)
    {
        var league = new LeagueType { LeagueName = "Isolated designation evidence" };
        db.Add(league);
        await db.SaveChangesAsync();
        int a=members[0], b=members[1], c=members[2], d=members[3];
        int[][] teams = [[a,b],[c,d]];
        var priorities = new KingQueenDrawPriorities("balanced","manual",[c,a,b],[c,a],[b],[d]);
        if (!priorities.Valid(teams,[]) || (priorities with {DemotedTop=[]}).Valid(teams,[])
            || (priorities with {RetainedTop=[a,b],DemotedTop=[c]}).Valid(teams,[])
            || (priorities with {Mode="random"}).Valid(teams,[])
            || !(priorities with {Mode="random",RetainedTop=[],DemotedTop=[]}).Valid(teams,[]))
            throw new Exception("Invalid generation evidence validation.");
        var script = await File.ReadAllTextAsync("tools/pickup/024-KingQueenPriorityHistory.sql");
        for (int draw=1;draw<=4;draw++)
        {
            var day = new DateTime(2020,1,draw);
            var version = Guid.NewGuid();
            db.Add(new LeagueNightWorkflow {LeagueId=league.ID,Activity="kq",Date=day,Step=7,Version=version,
                Configuration=JsonSerializer.Serialize(new {random=draw==3,appliedTopSource="stored",top=new[]{a,c},
                    low=Array.Empty<int>(),players=members.Take(4).Select(id=>new{id,top=id==a||id==c,bye=false})})});
            db.Add(new LeagueNightScramble {LeagueId=league.ID,Activity="kq",Date=day,RequestId=Guid.NewGuid(),
                VersionAfterSave=draw==2?Guid.NewGuid():version,ScrambleNumber=draw});
            foreach(var team in teams)
            {
                var row = new KingQueenTeam {LeagueID=league.ID,ScrambleNumber=draw,DateOfTeam=day,ScrambleWithScoresToBeSaved=true};
                db.Add(row);
                await db.SaveChangesAsync();
                foreach(var id in draw==4?team.Reverse():team.AsEnumerable())
                {
                    db.Add(new KingQueenPlayer {KingQueenTeamId=row.Id,PlayerId=id});
                    await db.SaveChangesAsync();
                }
            }
        }
        await db.Database.ExecuteSqlRawAsync(script);
        var rows = db.Set<KingQueenPriorityHistory>().AsNoTracking().Where(s=>s.LeagueId==league.ID);
        var valid = await rows.SingleAsync();
        if(valid.ScrambleNumber!=1 || valid.Evidence!="Reconstructed from original order")
            throw new Exception("Unexpected reconstruction.");
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE LeagueNightWorkflow SET Version=NEWID(),Configuration='{{}}' WHERE LeagueId={league.ID}");
        await db.Database.ExecuteSqlRawAsync(script);
        if((await rows.SingleAsync()).Document!=valid.Document) throw new Exception("Lost original evidence.");
        Console.WriteLine("PASS KQ priority history: explicit overflow and random, bound version, random exclusion, order mismatch, preservation and idempotence");
    }
}
