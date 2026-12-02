using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services;

public sealed partial class RotatingPairsSeason
{
    public HashSet<int> Memberships(int playerId) => Pairs.Where(p => p.First == playerId || p.Second == playerId ||
        (FormerMembers.GetValueOrDefault(p.Id)?.Contains(playerId) ?? false)).Select(p => p.Id)
        .Concat(Weeks.SelectMany(w => w.Courts).SelectMany(c => c.Seats.Where(s =>
        {
            var members = ScheduledMembers(c, s);
            return members.First == playerId || members.Second == playerId;
        }).Select(s => s.PairId))).ToHashSet();

    // Null means the game cannot establish an appearance for this player.
    public bool? Appearance(Week week, Court court, int playerId, int index)
    {
        var game = court.Games[index];
        if (game?.Kind is not ("Ordinary" or "Award") || !game.Left.HasValue || !game.Right.HasValue ||
            !court.Seats.Any(s => { var m = ScheduledMembers(court,s); return m.First == playerId || m.Second == playerId; })) return null;
        if (court.MissedGames.TryGetValue(playerId, out var missed)) return !missed.Contains(index + 1);
        foreach (var seat in court.Seats)
        {
            var members = ScheduledMembers(court,seat);
            var position = members.First == playerId ? "first" : members.Second == playerId ? "second" : null;
            if (position != null && court.UnlinkedAttendance?.TryGetValue(seat.PairId+"/"+position,out var seatMissed) == true)
                return !seatMissed.Contains(index+1);
        }
        if (court.Replacements.Any(r => r.Original == playerId && r.FromGame <= index + 1 && r.ThroughGame >= index + 1)) return false;
        return court.SourceSheet == null && week.Status != "Recorded" ? true : null;
    }

    public sealed record HistoryGame(int Number,int Rotation,string[] Side,string[] Opponents,int? Score,int? OpponentScore,
        int? Points,bool? Won,string Status);
    public sealed record HistoryCourt(int Week,string Date,int Number,bool ScheduleColumn,string Slot,string SourceSheet,
        Performance Credit,HistoryGame[] Games,string Playoff = null);
    public IEnumerable<HistoryCourt> PairCourts(int pairId, Standing standing)
    {
        int weekNumber = 0;
        foreach (var week in Weeks.OrderBy(w => w.Date))
        {
            weekNumber++;
            foreach (var court in week.Courts.Where(c => c.Seats.Length == 4 && c.Seats.Any(s => s.PairId == pairId)))
            {
                var credit = standing.History.FirstOrDefault(h => h.Date == week.Date && h.Court == court.Number && h.Slot == court.Slot);
                if (!court.HasResults && credit == null) continue;
                var rotations = Rotations(court.Seats.Select(s => s.PairId).ToArray());
                var names = court.Seats.ToDictionary(s => s.PairId,s => s.Name ?? Pairs.First(p => p.Id == s.PairId).Name);
                var games = new List<HistoryGame>();
                // An aggregate without any game evidence has no identifiable individual results.
                if (court.HasResults)
                    for (int index=0; index<court.Games.Length; index++)
                    {
                        var game = court.Games[index];
                        var rotation = rotations[index / 2];
                        bool left = rotation.Left.Contains(pairId);
                        var result = Credits(game,rotation).GetValueOrDefault(pairId);
                        var status = result == null ? week.Status == "Recorded" ? "Awaiting verification" :
                            game == null ? "Unscored" : "Incomplete" : game.Kind == "Ordinary" ? "Verified" : game.Kind;
                        games.Add(new(index+1,index/2+1,(left?rotation.Left:rotation.Right).Select(id=>names[id]).ToArray(),
                            (left?rotation.Right:rotation.Left).Select(id=>names[id]).ToArray(),left?game?.Left:game?.Right,
                            left?game?.Right:game?.Left,result?.Points,result?.Won,status));
                    }
                string playoff = null;
                if (week.Purpose=="Playoff") {
                    var stage=court.PlayoffStage;
                    var format=PlayoffOwner(week)?.Bracket.FirstOrDefault(d=>d.Format.Division==court.Seats[0].Division)?.Format;
                    playoff = stage==null || format==null ? "Playoff" : stage==format.Rounds.Length-1 ? "Championship" :
                        stage==0 ? "Opening round" : stage==format.Rounds.Length-2 ? "Semifinals" : $"Playoff round {stage+1}";
                    var detail=games.Where(g=>g.Points.HasValue).ToArray();
                    int points=detail.Sum(g=>g.Points.Value);
                    credit=new(week.Date,court.Number,court.Slot,points,detail.Count(g=>g.Won==true),detail.Count(g=>g.Won==false),
                        detail.Length,points,"Playoff scorecard",court.ScheduleColumn);
                }
                yield return new(weekNumber,week.Date,court.Number,court.ScheduleColumn,court.Slot,court.SourceSheet,credit,games.ToArray(),playoff);
            }
        }
    }

    public (int Played,int Known) PairAttendance(int pairId,int playerId)
    {
        int played = 0, known = 0;
        foreach (var week in Weeks)
        foreach (var court in week.Courts)
        {
            if (!court.Seats.Any(s => { var members=ScheduledMembers(court,s); return s.PairId == pairId &&
                (members.First == playerId || members.Second == playerId); })) continue;
            for (int i=0; i<court.Games.Length; i++)
                if (Appearance(week,court,playerId,i) is bool present) { known++; if (present) played++; }
        }
        return (played,known);
    }
}
