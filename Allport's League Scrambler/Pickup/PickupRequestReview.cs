using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Pickup;

public sealed partial class PickupController
{
    public sealed record RequestProfile([Required, StringLength(45)] string FirstName,
        [Required, StringLength(45)] string LastName, string Gender, int[] ReviewedMatches);

    [Authorize, ResponseCache(NoStore = true, Location = ResponseCacheLocation.None),
        HttpGet("sessions/{id:guid}/registrations/{registration:guid}/review")]
    public async Task<IActionResult> ReviewRequest(Guid id, Guid registration, string q)
    {
        if (!PickupEnvironment.Enabled) return NotFound();
        await using var db = new DataContext();
        var session = await db.PickupSessions.AsNoTracking().SingleOrDefaultAsync(row => row.Id == id);
        if (session == null || !CanManageSignIn(session)) return NotFound();
        var request = await db.PickupRegistrations.AsNoTracking().SingleOrDefaultAsync(row => row.Id == registration && row.SessionId == id);
        if (request == null) return NotFound();
        var matchable = CanMatchRequest(request);
        var term = PlayerNameMatches.Clean(q ?? request.Name);
        if (term.Length > 100) return Invalid("Enter at most 100 characters to search for a player.");
        var candidates = matchable ? await RequestCandidates(db, session, term) : [];
        return Ok(new
        {
            submittedName = request.Name, sessionName = session.Name, session.LocalDate, recurring = session.SeriesId.HasValue,
            state = PublicRegistrationState(request.State), matchable, canApprove = await SessionSignupOpen(db, session), candidates
        });
    }

    private sealed record RequestCandidate(int Id, string FirstName, string LastName, string Gender, string DisplayName,
        bool Exact, bool Member, bool Registered, bool Playing);

    private static async Task<RequestCandidate[]> RequestCandidates(DataContext db, PickupSession session, string term)
    {
        if (term.Length == 0) return [];
        var split = term.Split(' ', 2);
        var members = await db.PickupSeriesPlayers.AsNoTracking().Where(row => row.SeriesId == session.SeriesId)
            .ToDictionaryAsync(row => row.PlayerId);
        var directory = await db.Players.AsNoTracking().ToListAsync();
        var plausible = split.Length == 2 ? PlayerNameMatches.Find(split[0], split[1], directory)
            .Select(match => match.Id).ToHashSet() : [];
        var search = (await ProfileSearch.Match(db, term).Select(row => row.Id).ToArrayAsync()).ToHashSet();
        var matches = directory.Select(player =>
        {
            var alias = members.GetValueOrDefault(player.Id)?.DisplayName;
            var exact = string.Equals(term, PlayerNameMatches.Clean(ProfileName(player)), StringComparison.OrdinalIgnoreCase) ||
                string.Equals(term, PlayerNameMatches.Clean(alias), StringComparison.OrdinalIgnoreCase);
            return new { Player = player, Alias = alias, Exact = exact };
        }).Where(row => row.Exact || search.Contains(row.Player.Id) || plausible.Contains(row.Player.Id))
            .OrderByDescending(row => row.Exact).ThenBy(row => row.Player.LastName).ThenBy(row => row.Player.FirstName)
            .ThenBy(row => row.Player.Id).Take(100).ToArray();
        var dates = (await DatedRegistrations(db, session.Id)).Where(row => row.PlayerId.HasValue &&
            row.State != RegistrationState.ApprovedForPlayer).ToLookup(row => row.PlayerId.Value);
        return matches.Select(row => new RequestCandidate(row.Player.Id, row.Player.FirstName, row.Player.LastName,
            row.Player.Gender, row.Alias, row.Exact, members.ContainsKey(row.Player.Id), dates.Contains(row.Player.Id),
            dates[row.Player.Id].Any(entry => entry.State == RegistrationState.Confirmed &&
                IsPlaying(session, entry.Playing, entry.SeriesRsvp)))).ToArray();
    }

    private static bool CanMatchRequest(PickupRegistration request) =>
        request.State == RegistrationState.PendingApproval && request.AccountId == null && request.PlayerId == null;

    private static RegistrationState PublicRegistrationState(RegistrationState state) =>
        state == RegistrationState.ApprovedForPlayer ? RegistrationState.Confirmed : state;

    private async Task<IActionResult> ApproveForPlayer(DataContext db, PickupSession session,
        PickupRegistration request, DecisionInput input)
    {
        if (!CanMatchRequest(request)) return ConflictMessage("This request already belongs to a player or account.");
        // Joining an existing place does not use another spot. The attendance write checks capacity
        // while this occurrence is locked.
        if (await CannotJoin(db, session, allowWaitlist: true) is { } blocked) return blocked;
        Models.Player player;
        if (input.PlayerId is int playerId)
        {
            player = await db.Players.FindAsync(playerId);
            if (player == null) return Invalid("The selected player profile was not found.");
        }
        else
        {
            var profile = input.Profile;
            var result = await CreatePickupProfile(db, NormalizeGuestName(profile.FirstName),
                NormalizeGuestName(profile.LastName), profile.Gender, profile.ReviewedMatches);
            if (result.Error != null) return result.Error;
            player = result.Player;
        }
        var alreadyPlaying = await PlayingRegistrations(db, session.Id, session.CheckedInOnly).AnyAsync(row => row.PlayerId == player.Id);
        // Keep the original name and guest cookie on the request receipt. The permanent
        // player's attendance record and any saved draws retain their own identity.
        request.State = RegistrationState.ApprovedForPlayer;
        request.PlayerId = player.Id;
        request.Playing = false;
        var added = await AddToSignInRoster(db, session, [player], approvingRequest: true);
        return added is NoContentResult ? Ok(new
        {
            state = RegistrationState.Confirmed,
            message = alreadyPlaying ? ProfileName(player) + " is already playing in this session." : ProfileName(player) + " added to this game."
        }) : added;
    }
}
