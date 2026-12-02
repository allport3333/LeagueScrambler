using System.Security.Claims;
using System.Text.Json;
using Allport_s_League_Scrambler.Controllers;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

internal static class FallProfileChecks
{
    internal static async Task Run(RotatingPairsSeason season,string output)
    {
        var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        void Check(bool value,string label) { if (!value) throw new InvalidOperationException(label); }
        var controller=new RotatingPairsController { ControllerContext=new() { HttpContext=new DefaultHttpContext() } };
        Check(await controller.Statistics(521,8,1) is ForbidResult,"Private statistics exposed to anonymous request.");
        controller.HttpContext.User=new ClaimsPrincipal(new ClaimsIdentity([
            new(ClaimTypes.NameIdentifier,int.MaxValue.ToString()), new(ClaimTypes.Role,"Admin")],"InProcessTest"));
        var activity=new PlayerActivityController { ControllerContext=controller.ControllerContext };
        async Task<JsonElement> Export(string key,Task<IActionResult> response)
        {
            var ok=await response as OkObjectResult ?? throw new InvalidOperationException(key);
            var body=JsonSerializer.SerializeToElement(ok.Value,options);
            File.WriteAllText(Path.Combine(output,key+".json"),body.GetRawText());
            return body;
        }
        var management=await Export("current-season",controller.ViewSeason(521));
        Check(management.GetProperty("completedSeedingDates").GetArrayLength()==4 &&
            season.CompletedSeedingDates().SequenceEqual(["2026-09-16","2026-09-23","2026-09-30","2026-10-07"]),"Recorded seeding coverage.");
        var split=season.Divisions.Single(d=>d.Effective=="2026-10-21");
        var gold=split.Gold.Select(id=>season.Pairs.Single(p=>p.Id==id).Name).ToHashSet();
        Check(gold.SetEquals(["Matt/Casey","Hemory/Tara","Andrew/Andrea","Sean/Stephany","Chris/Erika","Brett/Crissey","Nick/Jamie","Kabir/Katrina","Nick/Lauren","Mark/Danielle","Tom/Stefanie","James/Jenny"])
            && split.Silver.Length==16 && season.Standings().All(s=>s.Division==(gold.Contains(s.Name)?"Gold":"Silver")),"Imported split differs from official.");
        var scores=season.Weeks.Where(w=>w.Status=="Recorded").SelectMany(w=>w.Courts).ToArray();
        var games=scores.SelectMany(c=>c.Games).ToArray();
        Check(scores.Length==70 && games.Length==420 && games.Count(RotatingPairsOperations.Complete)==413,"Historical score count.");
        var rows=season.Standings();
        Check(rows.Sum(s=>s.Games)==413*4 && rows.Sum(s=>s.Points)==29272,"Aggregate double counting.");
        var team=rows.Single(s=>s.Name=="Chris/Erika");
        Check(team.Games==60 && team.Points==1102 && team.Wins==36 && team.Losses==24 && team.DivisionRank==5,"Chris/Erika standing.");
        var browse=await Export("stats-0",controller.Statistics(521));
        Check(browse.GetProperty("standing").ValueKind==JsonValueKind.Null &&
            browse.GetProperty("standings").EnumerateArray().Sum(g=>g.GetProperty("rows").GetArrayLength())==28,"Unselected league standings missing.");
        await Export("stats-"+team.Id,controller.Statistics(521,team.Id));
        foreach(int player in new[]{1,11,1021})
        {
            await Export("identity-"+player,new StatisticsController().GetProfile(player));
            var history=await Export("profile-"+player,activity.History(player,1,521,true));
            var teams=history.GetProperty("pairs").GetProperty("521").GetProperty("teams").EnumerateArray().ToArray();
            Check(teams.Select(t=>t.GetProperty("id").GetInt32()).ToHashSet().SetEquals(season.Memberships(player)),"Profile membership mismatch.");
            var byPlayer=await Export("stats-0-"+player,controller.Statistics(521,playerId:player));
            Check(teams.Length==1 ? byPlayer.GetProperty("standing").GetProperty("id").GetInt32()==teams[0].GetProperty("id").GetInt32() :
                byPlayer.GetProperty("standing").ValueKind==JsonValueKind.Null,"Player-only navigation resolved an incorrect pair.");
            if(player==1021)Check(teams.Select(t=>t.GetProperty("name").GetString()).ToHashSet().SetEquals(["Todd/Crissey","Brett/Crissey"]),"Shared profile collapsed.");
            foreach(int pair in season.Memberships(player).Append(team.Id).Distinct())
            {
                var response=await Export($"stats-{pair}-{player}",controller.Statistics(521,pair,player));
                Check(response.GetProperty("linked").GetBoolean()==season.Memberships(player).Contains(pair),"Unverified profile association.");
                Check(response.GetProperty("attendanceKnown").GetInt32()==0,"Inferred individual attendance.");
                var courts=response.GetProperty("courts").EnumerateArray().ToArray();
                var detail=courts.SelectMany(c=>c.GetProperty("games").EnumerateArray()).ToArray();
                Check(courts.Length==10 && detail.Length==60,"Pair history lost slots.");
                if(pair==team.Id)Check(detail.All(g=>g.GetProperty("status").GetString()=="Verified") &&
                    detail.Sum(g=>g.GetProperty("points").GetInt32())==team.Points,"Scores or verified status lost.");
            }
        }
        Console.WriteLine($"Fall 521: 70 scored courts, 413 verified games, 7 pending, {season.Weeks.Sum(w=>w.OfficialPoints.Count)} official pair-week credits. Chris/Erika: {team.Games} games, {team.Points} points, {team.Wins}–{team.Losses}, Gold #{team.DivisionRank}. Verified profile and statistics controller responses.");
    }
}
