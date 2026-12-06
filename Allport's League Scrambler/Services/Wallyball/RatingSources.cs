using System;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Pickup;
using Allport_s_League_Scrambler.Controllers;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed partial class RatingSources
{
    private readonly DataContext db;
    private readonly RatingEvidence evidence;
    private readonly Dictionary<int, LeagueType> leagues;
    private readonly Dictionary<int,string> sports;
    private readonly Dictionary<int,int> types;
    private RatingSources(DataContext db, RatingEvidence evidence, Dictionary<int,LeagueType> leagues,
        Dictionary<int,string> sports, Dictionary<int,int> types)
        => (this.db,this.evidence,this.leagues,this.sports,this.types) = (db,evidence,leagues,sports,types);

    public static async Task<RatingEvidence> Read(DataContext db, DateOnly cutoff, Dictionary<int,string> reviewedSports)
    {
        var evidence = new RatingEvidence(cutoff);
        foreach (var p in await db.Players.AsNoTracking().Select(x=>new {x.Id,x.FirstName,x.LastName}).ToListAsync())
            evidence.Players.Add(p.Id,(p.FirstName+" "+p.LastName).Trim());
        var leagues = await db.Leagues.AsNoTracking().ToDictionaryAsync(l=>l.ID);
        var sports = new Dictionary<int,string>(reviewedSports);
        foreach (var series in await db.PickupSeries.AsNoTracking().Where(s=>s.LegacyLeagueId.HasValue).ToListAsync())
            if (!string.IsNullOrWhiteSpace(series.Sport)) sports[series.LegacyLeagueId.Value]=series.Sport;
        foreach (var f in await db.EventFacilities.AsNoTracking().Where(f=>f.Sport!=null).ToListAsync())
            if (!string.IsNullOrWhiteSpace(f.Sport)) sports[f.LeagueId] = f.Sport;
        var types = leagues.ToDictionary(l=>l.Key,l=>l.Value.EventTypeId);
        foreach (var c in await db.HistoricalActivityClassifications.AsNoTracking().OrderBy(c=>c.Id).ToListAsync())
            if (leagues.TryGetValue(c.LeagueId,out var linked) && linked.EventTypeId == c.OriginalType) types[c.LeagueId] = c.ActivityType;
        var adapters = new RatingSources(db,evidence,leagues,sports,types);
        foreach (var l in leagues.Values)
        {
            if (types[l.ID] == 2) adapters.League(l.ID,"Tournaments");
            else if (types[l.ID] == 3) adapters.League(l.ID,"Pickup");
            else if (l.Format == LeagueFormat.IndividualLadder) adapters.League(l.ID,"Ladder");
            else if (l.Format == LeagueFormat.RotatingPairs) adapters.League(l.ID,"Rotating Pairs");
            else {
                if (l.Format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.TeamPlayOnly) adapters.League(l.ID,"League Play");
                if (l.Format is LeagueFormat.TeamPlayAndKingQueen or LeagueFormat.KingQueenOnly) adapters.League(l.ID,"King Queen");
            }
        }
        await adapters.Draws();
        await adapters.FixedTeams();
        await adapters.Rotating();
        await adapters.Ladder();
        await adapters.Pickup();
        foreach (var archive in await db.Database.SqlQuery<Archive>($"SELECT Slug,Name FROM dbo.HistoricalSeason").ToListAsync())
        {
            var item = evidence.Event("archive/"+archive.Slug,archive.Name,"Historical imports",null);
            evidence.Issues.Add((item,item.Id,"Aggregate archive without individual game assignments and scores"));
        }
        var seeds=(await db.LeagueSettings.AsNoTracking().Where(s=>s.SettingName=="developmentSeedOwner")
            .Select(s=>s.LeagueId).ToListAsync()).Select(id=>"league/"+id).ToHashSet();
        for(int i=0;i<evidence.Games.Count;i++)
        {
            var g=evidence.Games[i];
            string issue=seeds.Contains(g.Event.Id)?"Development seed fixture":
                System.Text.RegularExpressions.Regex.IsMatch(g.Event.Name,@"\btest\b",System.Text.RegularExpressions.RegexOptions.IgnoreCase)
                    ?"Competition provenance needs review (test-labelled event)":null;
            if(issue!=null) evidence.Games[i]=g with { Issues=g.Issues.Append(issue).ToArray() };
        }
        return evidence;
    }
    private sealed record Archive(string Slug,string Name);
    private RatingEvent League(int id,string format) => evidence.Event("league/"+id,leagues[id].LeagueName,format,
        sports.GetValueOrDefault(id),types[id]==1 && leagues[id].Format==LeagueFormat.TeamPlayAndKingQueen);

    private static T ReadDocument<T>(string json) where T : class
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonSerializer.Deserialize<T>(json); }
        catch (JsonException) { return null; }
    }

    private async Task Pickup()
    {
        var sets = (await db.PickupGameSets.AsNoTracking().ToListAsync()).ToLookup(s=>s.SessionId);
        foreach (var s in await db.PickupSessions.AsNoTracking().ToListAsync())
        {
            var item = evidence.Event("pickup/"+s.Id,s.Name,"Pickup",s.Sport);
            foreach (var set in sets[s.Id])
            {
                var board=ReadDocument<PickupController.GameBoard>(set.BoardJson);
                if (board?.Teams==null || board.GamesPerMatchup<=0 || board.Teams.Length<2)
                {
                    evidence.Issues.Add((item,"pickup/"+set.Id,"Missing or invalid saved matchup board"));
                    continue;
                }
                var recorded=ReadDocument<PickupController.GameScore[]>(set.ScoresJson);
                var scores=(recorded??[]).Where(g=>g!=null).ToLookup(g=>(g.Matchup,g.Game));
                for (int i=0;i+1<board.Teams.Length;i+=2)
                for (int game=1;game<=board.GamesPerMatchup;game++)
                {
                    var pair = scores[(i/2+1,game)].ToArray();
                    var score = pair.Length==1 ? pair[0] : null;
                    evidence.Record(item,$"pickup/{set.Id}/{i/2+1}/{game}",s.LocalDate,item.Id,
                        (board.Teams[i]??[]).Select(p=>p?.PlayerId??0).ToArray(),(board.Teams[i+1]??[]).Select(p=>p?.PlayerId??0).ToArray(),
                        score?.First,score?.Second,null,true,set.IsActive?null:"Inactive Pickup scramble",
                        s.State is SessionState.Cancelled or SessionState.Draft?"Cancelled or draft session":null,
                        pair.Length>1?"Duplicate score":null,score!=null && score.First==score.Second?"Unverified tie":null);
                }
            }
        }
    }

    private async Task Ladder()
    {
        var slots = (await db.LadderWeekSlots.AsNoTracking().ToListAsync()).ToDictionary(s=>(s.WeekId,s.Court,s.PlayerId));
        var weeks = await db.LadderWeeks.AsNoTracking().ToDictionaryAsync(w=>w.Id);
        foreach (var g in await db.LadderGames.AsNoTracking().ToListAsync())
        {
            var w=weeks[g.WeekId];
            var rules=ReadDocument<LadderLeagueController.Rules>(w.Rules);
            var teams=ReadDocument<LadderCompetition.Game>(g.TeamIds);
            int Actual(int registered)
            {
                var s=slots.GetValueOrDefault((w.Id,g.Court,registered));
                return s==null || s.SubPlaying && s.PlayingPlayerId==registered ? 0 : s.PlayingPlayerId;
            }
            var valid=rules!=null && g.FirstScore is int a && g.SecondScore is int b && LadderCompetition.IsFinalScore(new(a,b),rules.Target,rules.Margin);
            evidence.Record(League(w.LeagueId,"Ladder"),$"ladder/{w.Id}/{g.Court}/{g.Number}",w.GameDate,"ladder/"+w.Id,
                (teams?.First??[]).Select(Actual).ToArray(),(teams?.Second??[]).Select(Actual).ToArray(),g.FirstScore,g.SecondScore,rules?.Target,teams?.First!=null && teams.Second!=null,
                valid?null:"Incomplete ladder game");
        }
    }
}
