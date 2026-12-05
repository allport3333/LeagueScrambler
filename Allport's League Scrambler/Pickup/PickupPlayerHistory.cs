using System;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Security;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("players/{playerId:int}/history")]
    public async Task<IActionResult> PlayerHistory(int playerId)
    {
        if (!PickupEnvironment.Enabled || !LeagueAccess.TryGetAccountId(User, out var account))
            return Ok(Array.Empty<object>());

        await using var db = new DataContext();
        var registrations = PlayerRegistrations(db, playerId);
        var sessions = await db.PickupSessions.AsNoTracking().Where(session =>
            registrations.Any(row => row.SessionId == session.Id) &&
            (session.OrganizerId == account || (session.SeriesId.HasValue && (User.IsInRole("Admin") ||
                db.PickupSeriesManagers.Any(manager => manager.SeriesId == session.SeriesId && manager.AccountId == account))) ||
             (session.State != SessionState.Draft &&
                db.PickupRegistrations.Any(row => row.SessionId == session.Id && row.AccountId == account &&
                    row.State == RegistrationState.Confirmed))))
            .OrderByDescending(session => session.LocalDate)
            .Select(session => new { session.Id, session.Name, session.LocalDate, session.Sport, session.State, session.SeriesId,
                CheckIn = registrations.Any(row => row.SessionId == session.Id && row.Playing == true && row.State == RegistrationState.Confirmed) })
            .ToListAsync();

        var sessionIds = sessions.Select(session => session.Id).ToArray();
        var registrationIds = (await registrations.Where(row => sessionIds.Contains(row.SessionId)).Select(row => row.Id).ToListAsync()).ToHashSet();
        var sets = await ActiveGameSets(db).AsNoTracking().Where(set => sessionIds.Contains(set.SessionId)).ToListAsync();
        var boards = sets.Select(set => (set.SessionId, Result: PlayerSet(set, playerId, registrationIds)))
            .Where(row => row.Result != null).ToLookup(row => row.SessionId, row => row.Result);
        return Ok(sessions.Where(session => session.CheckIn || boards.Contains(session.Id)).Select(session => new {
            session.Id, session.Name, Date = session.LocalDate, session.Sport, session.State, session.SeriesId,
            Sets = boards[session.Id].Count(), Byes = boards[session.Id].Count(result => result.Bye),
            ScoredGames = boards[session.Id].Sum(result => result.Scores.Length),
            RecordedPoints = boards[session.Id].Sum(result => result.Scores.Sum(score => score.For)),
            Wins = boards[session.Id].Sum(result => result.Scores.Count(score => score.For > score.Against)),
            Losses = boards[session.Id].Sum(result => result.Scores.Count(score => score.For < score.Against))
        }));
    }

    [HttpGet("sessions/{id:guid}/players/{playerId:int}/results")]
    public async Task<IActionResult> PlayerResults(Guid id, int playerId)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id);
        var mine = await FindRegistration(db, id);
        // Match the workspace's authorization for saved assignments and scores.
        if (session == null || !CanRead(session, mine) || (!IsOwner(session) && mine?.State != RegistrationState.Confirmed))
            return NotFound();
        var registrations = await PlayerRegistrations(db, playerId).Where(row => row.SessionId == id)
            .Select(row => new { row.Id, row.State, row.Playing }).ToListAsync();
        var ids = registrations.Select(row => row.Id).ToHashSet();
        var saved = await ActiveGameSets(db).AsNoTracking().Where(set => set.SessionId == id).OrderBy(set => set.Number).ToListAsync();
        var sets = saved.Select(set => PlayerSet(set, playerId, ids)).Where(result => result != null).ToArray();
        if (sets.Length == 0 && !registrations.Any(row => row.Playing == true && row.State == RegistrationState.Confirmed))
            return NotFound();
        return Ok(new { session.Name, Date = session.LocalDate, sets });
    }

    private static IQueryable<PickupRegistration> PlayerRegistrations(DataContext db, int playerId) =>
        db.PickupRegistrations.AsNoTracking().Where(row => row.State != RegistrationState.ApprovedForPlayer &&
            (row.PlayerId == playerId || (row.PlayerId == null && db.UsersPlayer.Any(link =>
                link.PlayerId == playerId && link.UserId == row.AccountId))));

    private static PickupPlayerSet PlayerSet(PickupGameSet set, int playerId, System.Collections.Generic.HashSet<Guid> registrations)
    {
        var board = Board(set);
        bool Matches(Participant player) => player.PlayerId == playerId || (player.PlayerId == null && registrations.Contains(player.Id));
        var team = Array.FindIndex(board.Teams, players => players.Any(Matches));
        if (team < 0)
            return board.Byes.Any(Matches) ? new PickupPlayerSet(set.Number, true, [], []) : null;
        var scores = Scores(set).Where(score => score.Matchup == team / 2 + 1).OrderBy(score => score.Game)
            .Select(score => team % 2 == 0 ? new PickupPlayerScore(score.Game, score.First, score.Second)
                : new PickupPlayerScore(score.Game, score.Second, score.First)).ToArray();
        return new PickupPlayerSet(set.Number, false, board.Teams[team].Select(player => player.Name).ToArray(), scores);
    }

    private sealed record PickupPlayerScore(int Game, int For, int Against);
    private sealed record PickupPlayerSet(int Number, bool Bye, string[] Team, PickupPlayerScore[] Scores);
}
