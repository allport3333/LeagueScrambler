using System;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    private static IQueryable<PickupGameSet> ActiveGameSets(DataContext db) => db.PickupGameSets.Where(set => set.IsActive);

    private static object PresentGameSet(PickupGameSet set) =>
        new { set.Id, set.Number, set.CreatedUtc, set.Version, set.IsActive, board = Board(set), scores = Scores(set) };

    [Authorize, SameOrigin, HttpPut("sessions/{id:guid}/sets/{setId:guid}/courts/{matchup:int}")]
    public Task<IActionResult> AssignCourt(Guid id, Guid setId, int matchup, CourtInput input) =>
        WithSession(id, async (db, session) =>
        {
            if (!CanManageSignIn(session)) return NotFound();
            if (session.State is not (SessionState.Published or SessionState.InProgress or SessionState.Completed))
                return ConflictMessage("Reopen this session to change its court assignments.");
            var set = await ActiveGameSets(db).AsNoTracking().SingleOrDefaultAsync(row => row.Id == setId && row.SessionId == id);
            if (set == null) return NotFound();
            if (input.Court is <= 0) return Invalid("Enter a positive whole court number or leave the court unassigned.");
            var board = Board(set);
            var count = board.Teams.Length / 2;
            if (matchup < 1 || matchup > count) return NotFound();
            if (set.Version != input.Version)
                return ConflictMessage("This scramble changed. Review the saved court and try again.");
            var courts = new int?[count];
            if (board.Courts != null) Array.Copy(board.Courts, courts, Math.Min(board.Courts.Length, count));
            if (courts[matchup - 1] == input.Court) return Ok(PresentGameSet(set));
            courts[matchup - 1] = input.Court;
            var updated = await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE dbo.PickupGameSet
                SET BoardJson = JSON_MODIFY(BoardJson, '$.Courts', JSON_QUERY({JsonSerializer.Serialize(courts)})),
                    Version = Version + 1
                WHERE Id = {setId} AND SessionId = {id} AND Version = {input.Version} AND IsActive = 1
                """);
            if (updated != 1) return ConflictMessage("This scramble changed. Review the saved court and try again.");
            var saved = await ActiveGameSets(db).AsNoTracking().SingleAsync(row => row.Id == setId);
            return Ok(PresentGameSet(saved));
        }, attendanceChangesOnly: true);

    public sealed record CourtInput(int Version, int? Court);

    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None), HttpGet("sessions/{id:guid}/sets/{setId:guid}")]
    public async Task<IActionResult> ViewSavedScramble(Guid id, Guid setId)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id);
        if (session == null) return NotFound();
        if (!CanManageSignIn(session))
        {
            var mine = await FindRegistration(db, id);
            if (!CanRead(session, mine) || mine?.State != RegistrationState.Confirmed) return NotFound();
        }
        var set = await ActiveGameSets(db).AsNoTracking().SingleOrDefaultAsync(row => row.SessionId == id && row.Id == setId);
        return set == null ? NotFound() : Ok(PresentGameSet(set));
    }

    [Authorize, SameOrigin, HttpPut("sessions/{id:guid}/sets/{setId:guid}/active")]
    public async Task<IActionResult> SetScrambleActive(Guid id, Guid setId, ScrambleActivityInput input)
    {
        int actor = 0;
        var changed = false;
        var result = await WithSession(id, async (db, session) =>
        {
            if (!CanManageSignIn(session) || !LeagueAccess.TryGetAccountId(User, out actor)) return NotFound();
            if (session.State is not (SessionState.Published or SessionState.InProgress or SessionState.Completed))
                return ConflictMessage("Reopen this session to manage its scrambles.");
            var set = await db.PickupGameSets.SingleOrDefaultAsync(row => row.Id == setId && row.SessionId == id);
            if (set == null) return NotFound();
            if (set.IsActive == input.Active) return NoContent();
            if (set.Version != input.Version) return ConflictMessage("This scramble changed. Reload and review it before trying again.");
            if (!input.Active && Scores(set).Length > 0 && !input.ConfirmScored)
                return Conflict(new { code = "pickup-scored-scramble", message = "Confirm removing this scramble’s scores from Pickup results." });
            set.IsActive = input.Active;
            if (!input.Active)
            {
                set.RemovedBy = actor;
                set.RemovedUtc = DateTimeOffset.UtcNow;
            }
            set.Version++;
            changed = true;
            return NoContent();
        }, lockSeries: true, attendanceChangesOnly: true);
        if (changed && result is NoContentResult)
            logger.LogInformation("Pickup scramble {GameSetId} in {SessionId} active set to {Active} by {AccountId}.", setId, id, input.Active, actor);
        return result;
    }

    public sealed record ScrambleActivityInput(int Version, bool Active, bool ConfirmScored = false);
}
