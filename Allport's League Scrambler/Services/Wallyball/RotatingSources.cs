using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Models;
using Microsoft.EntityFrameworkCore;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed partial class RatingSources
{
    private const string ConflictingAttendance = "Conflicting Rotating Pairs attendance";
    private const string OverlappingAppearances = "Overlapping Rotating Pairs appearances";
    private enum SeatEvidence { Unresolved, Inferred, SignIn, Lineup, Attendance, Substitute, Vacant }
    private sealed record RatedSeat(int Player, SeatEvidence Source, string Issue=null);
    private sealed record CourtSeat(int Pair, int? Player, bool Saved, bool? Present, string Issue);
    private sealed record CourtGame(Week Week, Court Court, string Source, DateOnly Date, Game Score,
        Rotation Rotation, RatedSeat[] Left, RatedSeat[] Right, bool Published, string[] Issues)
    {
        public bool Scored => Score is { Kind: "Ordinary", Left: not null, Right: not null };
        public bool Played => Scored && Score.Left >= 0 && Score.Right >= 0 && Score.Left != Score.Right &&
            Math.Max(Score.Left.Value,Score.Right.Value)==Week.Target && Published && Rotation!=null;
        public IEnumerable<RatedSeat> Players => Left.Concat(Right);
    }

    private async Task Rotating()
    {
        var rotating = leagues.Values.Where(l=>l.Format==LeagueFormat.RotatingPairs).ToArray();
        if (rotating.Length==0) return;
        var ids=rotating.Select(l=>l.ID).ToArray();
        var signedIn=(await db.PlayerSignIn.AsNoTracking().Where(s=>ids.Contains(s.LeagueId))
            .Select(s=>new {s.LeagueId,s.DateTime,s.PlayerId}).ToListAsync())
            .GroupBy(s=>(s.LeagueId,DateOnly.FromDateTime(s.DateTime)))
            .ToDictionary(g=>g.Key,g=>g.Select(s=>s.PlayerId).ToHashSet());
        foreach (var league in rotating)
        {
            var (_,season)=await RotatingPairsStore.Read(db,league.ID);
            var item=League(league.ID,"Rotating Pairs");
            var pairs=season.Pairs.ToDictionary(pair=>pair.Id);
            var games=new List<CourtGame>();
            foreach (var week in season.Weeks)
            {
                DateOnly.TryParseExact(week.Date,"yyyy-MM-dd",out var date);
                var signIn=signedIn.GetValueOrDefault((league.ID,date));
                foreach (var court in week.Courts)
                {
                    var source=$"pairs/{league.ID}/{week.Date}/{court.Slot}/{court.Number}";
                    if (court.Games.All(g=>g==null))
                    {
                        evidence.Issues.Add((item,source,"Court without individual game scores"));
                        continue;
                    }
                    var pairIds=court.Seats.Select(s=>s.PairId).ToArray();
                    var rotations=pairIds.Length==4 && pairIds.Distinct().Count()==4 ? Rotations(pairIds) : [];
                    var published=RotatingPairsEncounters.Scheduled(week) && season.PublishedCourt(week,court);
                    bool historical=court.SourceSheet!=null || week.Status=="Recorded";
                    for (int index=0;index<court.Games.Length;index++)
                    {
                        int number=index+1;
                        var rotation=index/2<rotations.Length ? rotations[index/2] : null;
                        var card=court.Seats.SelectMany(seat=>new[] {
                            ResolveSeat(season,court,pairs.GetValueOrDefault(seat.PairId),seat,"first",number),
                            ResolveSeat(season,court,pairs.GetValueOrDefault(seat.PairId),seat,"second",number)
                        }).ToArray();
                        var changes=court.Replacements.Where(r=>r.FromGame<=number && r.ThroughGame>=number).ToArray();
                        var issues=changes.Any(change=>!ValidReplacement(card,rotation,change)) ? new[] {ConflictingAttendance} : [];
                        var people=card.Select(seat=>ResolvePresence(seat,changes,historical,signIn)).ToArray();
                        RatedSeat[] Side(int[] side) => people.Where((_,i)=>side.Contains(card[i].Pair)).ToArray();
                        games.Add(new(week,court,$"{source}/{number}",date,court.Games[index],rotation,
                            Side(rotation?.Left??[]),Side(rotation?.Right??[]),published,issues));
                    }
                }
            }
            var overlaps=OverlappingGames(season,games);
            foreach (var game in games)
            {
                var seats=game.Players.ToArray();
                var reasons=game.Issues.Concat(seats.Select(seat=>seat.Issue)).ToList();
                if (!game.Published) reasons.Add("Unpublished or replaced court");
                if (game.Score!=null && game.Score.Kind!="Ordinary") reasons.Add("Forfeit or standings award");
                if (game.Scored && !game.Played && game.Published && game.Rotation!=null)
                    reasons.Add("Incomplete rotating pairs game");
                if (overlaps.Contains(game)) reasons.Add(OverlappingAppearances);
                var method=seats.Any(s=>s.Source==SeatEvidence.Inferred) ? RatingParticipation.Inferred :
                    seats.Any(s=>s.Source is SeatEvidence.SignIn or SeatEvidence.Attendance) ? RatingParticipation.Attendance :
                    RatingParticipation.Lineup;
                if (game.Rotation==null) method=RatingParticipation.Unresolved;
                int[] Players(RatedSeat[] side) => side.Where(seat=>seat.Player>0).Select(seat=>seat.Player).ToArray();
                evidence.RecordWithParticipation(item,game.Source,game.Date,$"{item.Id}/{game.Week.Date}",
                    Players(game.Left),Players(game.Right),game.Score?.Left,game.Score?.Right,game.Week.Target,game.Rotation!=null,
                    game.Scored ? new(method,seats.Any(s=>s.Source==SeatEvidence.Substitute),seats.Count(s=>s.Source==SeatEvidence.Vacant)) : null,
                    reasons.ToArray());
            }
        }
    }

    private static CourtSeat ResolveSeat(RotatingPairsSeason season, Court court, Pair pair, Seat seat, string position, int number)
    {
        bool first=position=="first";
        var key=$"{seat.PairId}/{position}";
        var saved=first ? seat.First : seat.Second;
        int? reviewed=court.AttendanceMembers?.TryGetValue(key,out int reviewedId)==true ? reviewedId : null;
        var imported=season.ImportedRoster.GetValueOrDefault(seat.PairId);
        var original=first ? imported?.First : imported?.Second;
        var roster=first ? pair?.First : pair?.Second;
        var dated=saved ?? reviewed ?? (court.SourceSheet!=null ? original : null);
        bool changed=season.FormerMembers.GetValueOrDefault(seat.PairId)?.Length>0;
        string issue=pair==null ? "Historical pair membership unresolved" :
            saved.HasValue && reviewed.HasValue && saved!=reviewed ? ConflictingAttendance :
            !dated.HasValue && (changed || original.HasValue && roster.HasValue && original!=roster)
                ? "Historical pair membership unresolved" : null;
        var player=dated ?? (issue==null ? roster ?? original : null);
        var missed=player is int id ? court.MissedGames.GetValueOrDefault(id) : null;
        var reviewedMissed=court.UnlinkedAttendance?.GetValueOrDefault(key);
        if (missed!=null && reviewedMissed!=null && missed.Contains(number)!=reviewedMissed.Contains(number))
            issue=ConflictingAttendance;
        var attendance=missed ?? reviewedMissed;
        return new(seat.PairId,player,saved.HasValue,attendance==null ? null : !attendance.Contains(number),issue);
    }

    private static bool ValidReplacement(CourtSeat[] seats, Rotation rotation, Replacement change)
    {
        var original=seats.Where(s=>s.Player==change.Original).ToArray();
        if (original.Length!=1) return false;
        if (!change.Split) return change.Player!=change.Original;
        var moved=seats.Where(s=>s.Player==change.Player && s.Player.HasValue).ToArray();
        return rotation!=null && moved.Length==1 && moved[0].Present!=false &&
            rotation.Left.Contains(original[0].Pair)!=rotation.Left.Contains(moved[0].Pair);
    }

    private static RatedSeat ResolvePresence(CourtSeat seat, Replacement[] changes, bool historical, HashSet<int> signIn)
    {
        if (seat.Issue!=null) return new(0,SeatEvidence.Unresolved,seat.Issue);
        if (seat.Player is not int player || player<=0) return new(0,SeatEvidence.Unresolved,
            seat.Present==false ? "Substitute identity unverified" : "Unlinked player");
        var replacements=changes.Where(change=>change.Original==player).ToArray();
        var splits=changes.Count(change=>change.Split && change.Player==player);
        if (replacements.Length>1 || splits>1 || replacements.Length>0 && (splits>0 || seat.Present==true))
            return new(0,SeatEvidence.Unresolved,ConflictingAttendance);
        if (replacements.Length==1)
            return replacements[0].Player is int substitute ? new(substitute,SeatEvidence.Substitute) : new(0,SeatEvidence.Vacant);
        if (splits==1) return new(0,SeatEvidence.Vacant);
        if (seat.Present==false) return new(0,SeatEvidence.Unresolved,"Substitute identity unverified");
        if (seat.Present==true) return new(player,SeatEvidence.Attendance);
        if (!historical && seat.Saved) return new(player,SeatEvidence.Lineup);
        if (signIn?.Contains(player)==true) return new(player,SeatEvidence.SignIn);
        return new(player,SeatEvidence.Inferred);
    }

    private static HashSet<CourtGame> OverlappingGames(RotatingPairsSeason season,List<CourtGame> games)
    {
        var conflicts=new HashSet<CourtGame>();
        var players=games.Where(game=>game.Played)
            .SelectMany(game=>game.Players.Where(seat=>seat.Player>0).Select(seat=>(Game:game,Seat:seat)))
            .GroupBy(appearance=>appearance.Seat.Player);
        foreach (var player in players)
        {
            var courts=player.GroupBy(appearance=>(appearance.Game.Week,appearance.Game.Court)).ToArray();
            for (int first=0;first<courts.Length;first++)
            for (int second=first+1;second<courts.Length;second++)
            {
                var a=courts[first];
                var b=courts[second];
                if (!season.Overlaps(a.Key.Week,a.Key.Court.Slot,b.Key.Week,b.Key.Court.Slot)) continue;
                bool aConfirmed=a.Any(p=>p.Seat.Source>=SeatEvidence.Lineup);
                bool bConfirmed=b.Any(p=>p.Seat.Source>=SeatEvidence.Lineup);
                if (!aConfirmed || bConfirmed) conflicts.UnionWith(a.Select(p=>p.Game));
                if (!bConfirmed || aConfirmed) conflicts.UnionWith(b.Select(p=>p.Game));
            }
        }
        return conflicts;
    }
}
