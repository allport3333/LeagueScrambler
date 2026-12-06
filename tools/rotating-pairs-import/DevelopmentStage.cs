using System.Data;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

internal static class DevelopmentStage
{
    internal static PairsCommand ReplaceNovemberAggregates(RotatingPairsSeason saved, RotatingPairsSeason proposed,
        string directory, string audit)
    {
        var date = NovemberScorecards.ScheduledDate;
        var before = saved.Weeks.Single(w => w.Date == date);
        var after = proposed.Weeks.Single(w => w.Date == date);
        if (before.Status != "Recorded" || before.OfficialPoints.Count != 28 || after.OfficialPoints.Count != 0 ||
            before.Courts.Count != 7 || after.Courts.Count != 7)
            throw new InvalidOperationException("Expected seven aggregate-only assignments with 28 official credits.");

        var standings = proposed.Standings(date).ToDictionary(r => r.Id);
        foreach (var court in before.Courts)
        {
            var source = after.Courts.Single(c => c.Number == court.Number && c.Slot == court.Slot);
            if (court.SourceSheet != "Official weekly standings only" || court.Games.Any(g => g != null) ||
                court.Replacements.Count != 0 || !court.ScheduleColumn || !source.ScheduleColumn ||
                !court.Seats.OrderBy(s => s.PairId).SequenceEqual(source.Seats.OrderBy(s => s.PairId)) ||
                source.SourceSheet?.StartsWith(NovemberScorecards.FileName + "/", StringComparison.Ordinal) != true ||
                source.Games.Length != 6 || source.Games.Any(g => g?.Left == null || g.Right == null))
                throw new InvalidOperationException($"Assignment {court.Number} conflicts with the source or already has results.");
            foreach (var seat in court.Seats)
            {
                var row = standings[seat.PairId].History.Single(h => h.Date == date);
                var official = before.OfficialPoints[seat.PairId];
                if (row.Games != 6 || row.Points != official.Points || row.Wins != official.Outcomes?.Wins ||
                    row.Losses != official.Outcomes?.Losses)
                    throw new InvalidOperationException($"Detailed results disagree with the prior credits for {seat.Name}.");
            }
            court.Seats = source.Seats;
            court.SourceSheet = source.SourceSheet;
        }
        var hash = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(directory, NovemberScorecards.FileName))));
        var command = new PairsCommand { Action = "scores", Date = date, Confirm = true,
            Scores = after.Courts.Select(c => new PairsCommand.CourtScore(c.Number, c.Slot, c.Games)).ToArray(),
            Reason = $"7 sheets printed {NovemberScorecards.PrintedDate} matched to {date}. CSV SHA256 {hash}. {audit}" };
        RotatingPairsOperations.Apply(saved, command, []);
        return command;
    }

    // Compare the live revision, including any organizer-created drafts, with the same
    // revision after linking. Only the reviewed identity fields can change.
    internal static string CompetitionSnapshot(RotatingPairsSeason season)
    {
        var copy = JsonSerializer.Deserialize<RotatingPairsSeason>(JsonSerializer.Serialize(season))!;
        copy.ImportedRoster.Clear();
        copy.Pairs = copy.Pairs.Select(pair => pair with { First = null, Second = null }).ToList();
        foreach (var court in copy.Weeks.Where(w => w.Status is "Draft" or "Published").SelectMany(w => w.Courts).Where(c => !c.Protected))
            court.Seats = court.Seats.Select(seat => seat with { First = null, Second = null }).ToArray();
        return JsonSerializer.Serialize(copy);
    }
    private const string LeagueName = "Fall 2026 Rotating Pairs Wallyball (Import Review)";
    internal static async Task Save(string directory, RotatingPairsSeason season, string backup, int debugPid, string? releaseAssignment)
    {
        var debugDir = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../..", "Allport's League Scrambler/bin/Debug/net10.0"));
        using var debug = Process.GetProcessById(debugPid);
        if (!StringComparer.OrdinalIgnoreCase.Equals(Path.GetDirectoryName(debug.MainModule?.FileName), debugDir))
            throw new InvalidOperationException("The supplied PID must belong to this checkout's Visual Studio Debug apphost.");
        // Local shared memory and Windows credentials only. There is deliberately no arbitrary database parameter.
        Environment.SetEnvironmentVariable("LEAGUESCRAMBLER_DB_CONNECTION", new SqlConnectionStringBuilder
        {
            DataSource = "lpc:localhost", InitialCatalog = "LeagueScramblerDev", IntegratedSecurity = true,
            TrustServerCertificate = true, ApplicationName = "Fall2026DevelopmentReview"
        }.ConnectionString);
        await using var db = new DataContext();
        await db.Database.OpenConnectionAsync();
        var target = await db.Database.SqlQuery<string>($@"SELECT CONVERT(nvarchar(128), SERVERPROPERTY('MachineName')) + '/' + DB_NAME() AS Value").SingleAsync();
        if (target != Environment.MachineName + "/LeagueScramblerDev") throw new InvalidOperationException("Unexpected server or catalog.");
        var live = await db.Database.SqlQuery<int>($@"SELECT COUNT(*) AS Value FROM sys.dm_exec_sessions
            WHERE host_process_id={debugPid} AND host_name=HOST_NAME() AND database_id=DB_ID()").SingleAsync();
        if (live < 1) throw new InvalidOperationException("The Debug application has no verified connection to this Development catalog.");
        var verifiedBackup = await db.Database.SqlQuery<int>($@"SELECT COUNT(*) AS Value FROM msdb.dbo.backupset b
            JOIN msdb.dbo.backupmediafamily f ON f.media_set_id=b.media_set_id
            WHERE database_name=DB_NAME() AND b.database_guid=(SELECT database_guid FROM sys.database_recovery_status WHERE database_id=DB_ID())
            AND b.type='D' AND b.is_copy_only=1 AND b.has_backup_checksums=1 AND b.is_damaged=0
            AND b.backup_finish_date>=DATEADD(hour,-24,GETDATE()) AND f.physical_device_name={backup}").SingleAsync();
        if (verifiedBackup != 1) throw new InvalidOperationException("Supply the recent verified full backup of this Development database.");
        await db.Database.ExecuteSqlInterpolatedAsync($"RESTORE VERIFYONLY FROM DISK={backup} WITH CHECKSUM");
        string[] inputs = ["source-manifest.csv", "score-transcription.json", "RotatingPairsOfficialPoints.csv",
            "RotatingPairsCourtScores.csv", "RotatingPairsAdditionalSchedule.csv"];
        var digest = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join("|", inputs.Select(file =>
            Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(directory, file)))))))));
        var audit = "Source manifest and inputs " + digest + ". Windows operator " +
            await db.Database.SqlQuery<string>($"SELECT ORIGINAL_LOGIN() AS Value").SingleAsync();
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        await db.Database.ExecuteSqlRawAsync(@"DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource='Fall2026RotatingPairsDevelopmentStage',
            @LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000; IF @r<0 THROW 51010,'Review import busy',1;");
        var sourceIds = await db.Database.SqlQuery<int>($@"SELECT LeagueId AS Value FROM dbo.RotatingPairsRevision
            WHERE Revision=1 AND Action='source-import' AND Reason LIKE {"Source manifest and inputs " + digest + ".%"}").ToListAsync();
        var league = await db.Leagues.SingleOrDefaultAsync(l => l.LeagueName == LeagueName || sourceIds.Contains(l.ID));
        if (league?.ID != 521 || league.Format != LeagueFormat.RotatingPairs || !league.IsActive || !sourceIds.Contains(league.ID))
            throw new InvalidOperationException("The verified, active Development source-import league 521 is required.");
        var resource = "LeagueScrambler:MatchupScores:" + league.ID;
        await db.Database.ExecuteSqlInterpolatedAsync($@"DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={resource},
            @LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000; IF @r<0 THROW 51010,'League is busy',1;");
        var (revision, saved) = await RotatingPairsStore.Read(db, league.ID);
        var original = await db.Database.SqlQuery<int>($@"SELECT COUNT(*) AS Value FROM dbo.RotatingPairsRevision
            WHERE LeagueId={league.ID} AND Revision=1 AND Action='source-import' AND Reason LIKE {"Source manifest and inputs " + digest + ".%"}").SingleAsync();
        if (original == 1 && (releaseAssignment == "link-identities" || saved.ImportedRoster.Count > 0))
        {
            var plan = ReviewedRoster.Read(directory);
            var ids = plan.SelectMany(r => r.Members).Where(m => m.DevelopmentId.HasValue).Select(m => m.DevelopmentId!.Value).ToArray();
            var players = await db.Players.Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
            var memberships = await db.PlayersLeagues.Where(m => m.LeagueID == league.ID).ToDictionaryAsync(m => m.PlayerID);
            var expectedMemberships = memberships.Keys.Concat(ids).ToHashSet();
            ReviewedRoster.Apply(season, plan, players);
            if (releaseAssignment == "link-identities")
            {
                var before = JsonSerializer.Serialize(saved.Standings());
                var old = JsonSerializer.Serialize(saved);
                var competition = CompetitionSnapshot(saved);
                ReviewedRoster.Apply(saved, plan, players);
                if (before != JsonSerializer.Serialize(saved.Standings()) || ids.Any(id => RotatingPairsStore.Played(saved, id) != 0) ||
                    CompetitionSnapshot(saved) != competition)
                    throw new InvalidOperationException("Unexpected change to scores, attendance or unrelated memberships.");
                foreach (var id in ids.Distinct()) Allport_s_League_Scrambler.Controllers.ScrambleDataController.EnsureExistingMembership(db, memberships, league.ID, id, 0);
                await db.SaveChangesAsync();
                if (old != JsonSerializer.Serialize(saved))
                {
                    var proof = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(directory, "identity-mapping.json"))));
                    await RotatingPairsStore.Append(db, league.ID, 0, ++revision, new PairsCommand { Action = "link-roster", Reason = $"{ids.Length} reviewed Development roster positions. Mapping SHA256 {proof}. {audit}" }, saved);
                }
            }
            if (!(await db.PlayersLeagues.Where(m => m.LeagueID == league.ID).Select(m => m.PlayerID).ToListAsync()).ToHashSet().SetEquals(expectedMemberships)) throw new InvalidOperationException("Development membership mismatch.");
        }
        if (original == 1 && releaseAssignment != null && releaseAssignment != "link-identities" && JsonSerializer.Serialize(season) != JsonSerializer.Serialize(saved))
        {
            foreach (var key in releaseAssignment.Split(',').Distinct(StringComparer.Ordinal))
            {
                if (key == "november-18-scorecards")
                {
                    var recovered = ReplaceNovemberAggregates(saved, season, directory, audit);
                    if (JsonSerializer.Serialize(season) != JsonSerializer.Serialize(saved))
                        throw new InvalidOperationException("The supplement would affect data outside the seven approved scorecards.");
                    await RotatingPairsStore.Append(db, league.ID, 0, ++revision, recovered, saved);
                    continue;
                }
                if (key == "verified-weekly-outcomes")
                {
                    // Only add supported outcome metadata to an existing official point reference.
                    // Every other field and every existing record must survive the final comparison.
                    int count = 0;
                    foreach (var w in saved.Weeks)
                    foreach (var (id, proposedTotal) in season.Weeks.Single(v => v.Date == w.Date).OfficialPoints)
                    {
                        if (proposedTotal.Outcomes == null || !w.OfficialPoints.TryGetValue(id, out var existing) ||
                            existing == proposedTotal) continue;
                        if (existing.Outcomes != null || existing != (proposedTotal with { Outcomes = null }) ||
                            proposedTotal.Outcomes.Wins < 0 || proposedTotal.Outcomes.Losses < 0 ||
                            proposedTotal.Outcomes.Wins + proposedTotal.Outcomes.Losses != 6 ||
                            string.IsNullOrWhiteSpace(proposedTotal.Outcomes.Source))
                            throw new InvalidOperationException("Conflicting historical weekly result.");
                        w.OfficialPoints[id] = proposedTotal;
                        count++;
                    }
                    if (count > 0)
                    {
                        var reportHash = Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(directory, "historical-outcomes.json"))));
                        var entry = new PairsCommand { Action = "historical-wins", Reason = $"{count} verified weekly records. Review SHA256 {reportHash}. {audit}" };
                        await RotatingPairsStore.Append(db, league.ID, 0, ++revision, entry, saved);
                    }
                    continue;
                }
                var selected = saved.Weeks.SelectMany(w => w.Courts.Select(c => (Week: w, Court: c)))
                    .Single(v => v.Week.Date + "/" + v.Court.Number == key);
                var proposed = season.Weeks.Single(w => w.Date == selected.Week.Date).Courts.Single(c => c.Number == selected.Court.Number);
                if (JsonSerializer.Serialize(selected.Court.Games) == JsonSerializer.Serialize(proposed.Games)) continue;
                if (selected.Week.Status != "Recorded" || selected.Court.SourceSheet != proposed.SourceSheet ||
                    !proposed.Games.Any(g => g != null) || selected.Court.Games.Where((g,i) => g != null &&
                        JsonSerializer.Serialize(g) != JsonSerializer.Serialize(proposed.Games[i])).Any())
                    throw new InvalidOperationException("Only independently verified missing scores can be released.");
                var command = new PairsCommand { Action = "scores", Confirm = true, Date = selected.Week.Date,
                    Scores = [new(selected.Court.Number, selected.Court.Slot, proposed.Games)],
                    Reason = "Verified four-pair assignment " + key + ", sheet " + proposed.SourceSheet + ". " + audit };
                RotatingPairsOperations.Apply(saved, command, []);
                await RotatingPairsStore.Append(db, league.ID, 0, ++revision, command, saved);
            }
            (revision, saved) = await RotatingPairsStore.Read(db, league.ID);
        }
        if (original != 1 || (releaseAssignment != "link-identities" && JsonSerializer.Serialize(season) != JsonSerializer.Serialize(saved)))
            throw new InvalidOperationException("Existing source or saved results differ. Review an audited correction. No data was replaced.");
        var standings = saved.Standings();
        if (RotatingPairsStore.Played(saved, 0) != 0 || standings.Length != 28 ||
            saved.Pairs.SelectMany(p => new[] {p.First,p.Second}).OfType<int>().Except(await db.PlayersLeagues.Where(m => m.LeagueID == league.ID).Select(m => m.PlayerID).ToListAsync()).Any())
            throw new InvalidOperationException("Unexpected player association in isolated Development review.");
        await tx.CommitAsync();
        File.WriteAllText(Path.Combine(directory, "development-readback.json"), JsonSerializer.Serialize(new {
            database = target, leagueId = league.ID, league.LeagueName, league.IsActive, revision, sourceDigest = digest,
            assignments = saved.Weeks.Sum(w => w.Courts.Count), sourceAssignments = season.Weeks.Sum(w => w.Courts.Count), games = saved.Weeks.SelectMany(w => w.Courts).Sum(c => c.Games.Count(g => g != null)),
            weeklyAggregates = saved.Weeks.Sum(w => w.OfficialPoints.Count), standings
        }, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
        // In-process readback exercises the normal controller using a test principal; no sign-in or account is created.
        var controller = new Allport_s_League_Scrambler.Controllers.RotatingPairsController();
        controller.ControllerContext = new Microsoft.AspNetCore.Mvc.ControllerContext { HttpContext = new Microsoft.AspNetCore.Http.DefaultHttpContext() };
        if (await controller.ViewSeason(league.ID) is not Microsoft.AspNetCore.Mvc.ForbidResult)
            throw new InvalidOperationException("Anonymous access to the review league was accepted.");
        controller.HttpContext.User = new System.Security.Claims.ClaimsPrincipal(new System.Security.Claims.ClaimsIdentity([
            new(System.Security.Claims.ClaimTypes.NameIdentifier, int.MaxValue.ToString()), new(System.Security.Claims.ClaimTypes.Role, "Admin")], "InProcessTest"));
        if (await controller.ViewSeason(league.ID) is not Microsoft.AspNetCore.Mvc.OkObjectResult view)
            throw new InvalidOperationException("Cannot read the Development review league through the season controller.");
        File.WriteAllText(Path.Combine(directory, "development-view.json"),
            JsonSerializer.Serialize(view.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web)));
        if (saved.ImportedRoster.Count > 0)
        {
            var history = new Allport_s_League_Scrambler.Controllers.PlayerActivityController { ControllerContext = controller.ControllerContext };
            var checks = new List<object>();
            foreach (var pair in saved.Pairs)
            foreach (int id in new[] {pair.First, pair.Second}.OfType<int>())
            {
                if (await history.History(id, 1, league.ID, true) is not Microsoft.AspNetCore.Mvc.OkObjectResult profile)
                    throw new InvalidOperationException("Linked profile history failed.");
                var json = JsonSerializer.SerializeToElement(profile.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
                var result = json.GetProperty("pairs").GetProperty(league.ID.ToString());
                var team = result.GetProperty("teams").EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == pair.Id);
                var standing = standings.Single(s => s.Id == pair.Id);
                if (result.GetProperty("played").GetInt32() != 0 || team.GetProperty("points").GetInt32() != standing.Points ||
                    team.GetProperty("wins").GetInt32() != standing.Wins || team.GetProperty("losses").GetInt32() != standing.Losses ||
                    team.GetProperty("divisionRank").GetInt32() != standing.DivisionRank)
                    throw new InvalidOperationException("Profile did not preserve the pair record and historical attendance.");
                checks.Add(new { playerId = id, pairId = pair.Id, pair.Name, standing.Division, standing.DivisionRank, standing.Points, standing.Wins, standing.Losses, personalGames = 0 });
            }
            File.WriteAllText(Path.Combine(directory,"RotatingPairsProfileVerification.json"), JsonSerializer.Serialize(checks,new JsonSerializerOptions(JsonSerializerDefaults.Web){WriteIndented=true}));
        }
        Console.WriteLine($"Verified isolated Development league {league.ID}, revision {revision}; backup verified.");
    }
}
