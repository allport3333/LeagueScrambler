using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Controllers;

[ApiController, Authorize(Roles = "Admin,Manager"), Route("api/historical-administration")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class HistoricalAdministrationController : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Tools()
    {
        if (!LeagueAccess.TryGetAccountId(User, out var account)) return Unauthorized();
        if (User.IsInRole("Admin")) return Ok(new { classifications = true, events = true, seasons = true, ratings = true });

        await using var db = new DataContext();
        var assigned = db.UserLeagues.Where(link => link.UserId == account).Select(link => link.LeagueTypeId);
        var legacy = db.Leagues.Where(row => row.EventTypeId == 1 && assigned.Contains(row.ID));
        var classifications = await PlayerActivityController.HasClassifications(db);
        var events = await HistoricalEventReviewController.HasStorage(db) &&
            (await db.TournamentConfigurations.AnyAsync(row => row.OwnerUserId == account &&
                db.Leagues.Any(league => league.ID == row.LeagueId && league.EventTypeId == 2))
            || (classifications ? await legacy.AnyAsync(row =>
                db.HistoricalActivityClassifications.Where(change => change.LeagueId == row.ID && change.OriginalType == 1)
                    .OrderByDescending(change => change.Id).Select(change => (int?)change.ActivityType).FirstOrDefault() != 3)
                : await legacy.AnyAsync()));
        var seasons = await HistoricalSeasonsController.HasManagedSeasons(db, account);
        return Ok(new { classifications = classifications && await legacy.AnyAsync(), events, seasons });
    }
}
