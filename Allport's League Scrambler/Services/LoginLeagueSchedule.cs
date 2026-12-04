using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Controllers;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Security;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Services;

internal static class LoginLeagueSchedule
{
    private sealed record Start(DateOnly Day, TimeOnly? Time = null);

    internal static IQueryable<PlayersLeague> Memberships(DataContext db, int accountId) =>
        db.PlayersLeagues.Where(member => db.UsersPlayer.Any(link => link.UserId == accountId &&
            link.PlayerId == member.PlayerID && db.Players.Any(player => player.Id == link.PlayerId)));

    internal static async Task<int?> Choose(DataContext db, int accountId, int? preferredLeagueId, DateTime utcNow)
    {
        var memberships = await (from member in Memberships(db, accountId)
            join league in db.Leagues on member.LeagueID equals league.ID
            where league.IsActive && league.EventTypeId == 1
            select new { member.LeagueID, league.Format, member.PlayerID }).ToArrayAsync();
        var easternNow = AttendanceRules.EasternNow(utcNow);
        var candidates = new List<(int Id, Start Next)>();
        foreach (var league in memberships.GroupBy(member => (Id: member.LeagueID, member.Format)))
        {
            var (id, format) = league.Key;
            var players = league.Select(member => member.PlayerID).Distinct().ToArray();
            Start next = null;
            if (format == LeagueFormat.RotatingPairs)
            {
                var (_, season) = await RotatingPairsStore.Read(db, id);
                var pairs = season.PlayerPairs(players);
                if (pairs.Length > 0) next = NextPairs(season, pairs, easternNow);
            }
            if (format == LeagueFormat.IndividualLadder)
                next = await NextLadder(db, id, players, utcNow);
            if (LeagueFormatPolicy.AllowsFixedTeams(format))
                next = await NextTeam(db, id, players, easternNow);
            if (LeagueFormatPolicy.AllowsKingQueen(format))
                next = new[] { next, await NextKingQueen(db, id, easternNow) }.Where(start => start != null)
                    .OrderBy(start => start.Day).ThenBy(start => start.Time ?? TimeOnly.MaxValue).FirstOrDefault();
            candidates.Add((id, next));
        }

        // Date-only nights remain eligible all day. On the same day, an advertised
        // start can take precedence without inventing a time for a date-only night.
        return candidates.OrderBy(candidate => candidate.Next?.Day ?? DateOnly.MaxValue)
            .ThenBy(candidate => candidate.Next?.Time ?? TimeOnly.MaxValue)
            .ThenByDescending(candidate => candidate.Id == preferredLeagueId)
            .ThenByDescending(candidate => candidate.Id)
            .Select(candidate => (int?)candidate.Id).FirstOrDefault();
    }

    private static async Task<Start> NextTeam(DataContext db, int id, int[] players, DateTime now)
    {
        var ownTeams = db.LeagueTeamPlayer.Where(row => players.Contains(row.PlayerId)).Select(row => row.LeagueTeamId);
        var today = now.Date;
        var games = db.LeagueSchedule.Where(game => game.LeagueId == id && game.Date >= today &&
            (game.Date >= now || game.Date == game.Date.Date) && game.Team1Id != game.Team2Id &&
            game.Team1.LeagueID == id && game.Team2.LeagueID == id &&
            (ownTeams.Contains(game.Team1Id) || ownTeams.Contains(game.Team2Id)) &&
            !db.LeagueNightWorkflows.Any(night => night.LeagueId == id && night.Date == game.Date.Date &&
                night.Activity == "team" && night.CompletedUtc.HasValue));

        // A score series can be saved from Team Scores without completing a Workspace night.
        var scores = db.LeagueTeamScore.Where(score => score.Date >= today &&
            score.LeagueTeam.LeagueID == id && score.OpponentsTeam.LeagueID == id);
        var upcoming = await games.Where(game => !scores.Any(score => score.Date.Date == game.Date.Date &&
                score.LeagueTeamId == game.Team1Id && score.OpponentsLeagueTeamId == game.Team2Id) ||
            scores.Count(score => score.Date.Date == game.Date.Date && score.LeagueTeamId == game.Team1Id &&
                score.OpponentsLeagueTeamId == game.Team2Id) !=
            scores.Count(score => score.Date.Date == game.Date.Date && score.LeagueTeamId == game.Team2Id &&
                score.OpponentsLeagueTeamId == game.Team1Id))
            .Select(game => new { game.Date, First = game.Team1.Division, Second = game.Team2.Division }).ToArrayAsync();
        if (upcoming.Length == 0) return null;

        var cancellations = ScheduleManagementController.EventsExist(db)
            ? await db.LeagueScheduleEvent.Where(entry => entry.LeagueId == id && entry.Date >= today &&
                entry.EventType == "NoGames").Select(entry => new { entry.Date, entry.DivisionKey }).ToListAsync() : [];
        var divisions = cancellations.Any(entry => !string.IsNullOrEmpty(entry.DivisionKey))
            ? await db.LeagueDivision.Where(division => division.LeagueID == id).ToListAsync() : [];
        return upcoming.Where(game => !cancellations.Any(entry => entry.Date.Date == game.Date.Date &&
                (string.IsNullOrEmpty(entry.DivisionKey) || entry.DivisionKey == ScheduleManagementController.DivisionKey(game.First, divisions) ||
                 entry.DivisionKey == ScheduleManagementController.DivisionKey(game.Second, divisions))))
            .OrderBy(game => game.Date.Date).ThenBy(game => game.Date == game.Date.Date).ThenBy(game => game.Date)
            .Select(game => new Start(DateOnly.FromDateTime(game.Date), game.Date == game.Date.Date ? null : TimeOnly.FromDateTime(game.Date)))
            .FirstOrDefault();
    }

    private static async Task<Start> NextKingQueen(DataContext db, int id, DateTime now)
    {
        var dates = await LeagueAttendanceAvailability.ScheduledDates(db, id);
        var completed = await db.LeagueNightWorkflows.Where(night => night.LeagueId == id && night.Date >= now.Date &&
            night.Activity == "kq" && night.CompletedUtc.HasValue).Select(night => night.Date).ToArrayAsync();
        return dates.Select(date => DateOnly.ParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture))
            .Where(date => date >= DateOnly.FromDateTime(now) && !completed.Any(day => DateOnly.FromDateTime(day) == date))
            .Select(date => new Start(date)).FirstOrDefault();
    }

    private static Start NextPairs(RotatingPairsSeason season, int[] pairs, DateTime now) =>
        (from week in season.Weeks
         where week.Status == "Published" && LeagueAttendanceAvailability.TryDate(week.Date, out _)
         from court in week.Courts
         where season.PublishedCourt(week, court) && court.Seats.Any(seat => pairs.Contains(seat.PairId)) &&
             !court.Games.All(RotatingPairsOperations.Complete)
         where TimeOnly.TryParseExact(court.Slot, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)
         let day = DateOnly.ParseExact(week.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture)
         let time = TimeOnly.ParseExact(court.Slot, "HH:mm", CultureInfo.InvariantCulture)
         where day.ToDateTime(time) >= now
         orderby day, time
         select new Start(day, time)).FirstOrDefault();

    private static async Task<Start> NextLadder(DataContext db, int id, int[] players, DateTime utcNow)
    {
        var today = DateOnly.FromDateTime(await LeagueAttendanceAvailability.LocalNow(db, id, utcNow));
        var calendar = await LadderCalendar.Read(db, id);
        var dates = await db.LadderWeeks.Where(week => week.LeagueId == id && week.GameDate >= today &&
            !week.FinalizedUtc.HasValue && db.LadderWeekSlots.Any(slot => slot.WeekId == week.Id && players.Contains(slot.PlayingPlayerId)))
            .OrderBy(week => week.GameDate).Select(week => week.GameDate).ToArrayAsync();
        return dates.Where(date => !calendar.Any(day => day.Date == date && day.Canceled))
            .Select(date => new Start(date)).FirstOrDefault();
    }
}
