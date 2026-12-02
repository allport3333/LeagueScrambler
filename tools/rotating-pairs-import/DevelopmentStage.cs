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
        var created = league == null;
        if (created)
        {
            league = new LeagueType { LeagueName = LeagueName, Format = LeagueFormat.RotatingPairs, IsActive = true, EventTypeId = 1 };
            db.Leagues.Add(league);
            await db.SaveChangesAsync();
            db.LeagueSettings.Add(new LeagueSettings { LeagueId = league.ID, SettingName = "dayOfLeague", SettingValue = "Wednesday" });
            await db.SaveChangesAsync();
            // The Windows operator is recorded in Reason. Zero marks an offline import without an application account.
            await RotatingPairsStore.Append(db, league.ID, 0, 1, new PairsCommand { Action = "source-import", Reason = audit }, season);
        }
        if (league!.Format != LeagueFormat.RotatingPairs || !league.IsActive) throw new InvalidOperationException("Existing league conflicts with the import.");
        var resource = "LeagueScrambler:MatchupScores:" + league.ID;
        await db.Database.ExecuteSqlInterpolatedAsync($@"DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource={resource},
            @LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000; IF @r<0 THROW 51010,'League is busy',1;");
        var (revision, saved) = await RotatingPairsStore.Read(db, league.ID);
        var original = await db.Database.SqlQuery<int>($@"SELECT COUNT(*) AS Value FROM dbo.RotatingPairsRevision
            WHERE LeagueId={league.ID} AND Revision=1 AND Action='source-import' AND Reason LIKE {"Source manifest and inputs " + digest + ".%"}").SingleAsync();
        if (original == 1 && releaseAssignment != null && JsonSerializer.Serialize(season) != JsonSerializer.Serialize(saved))
        {
            foreach (var key in releaseAssignment.Split(',').Distinct(StringComparer.Ordinal))
            {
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
        if (original != 1 || JsonSerializer.Serialize(season) != JsonSerializer.Serialize(saved))
            throw new InvalidOperationException("Existing source or saved results differ. Review an audited correction. No data was replaced.");
        var standings = saved.Standings();
        if (RotatingPairsStore.Played(saved, 0) != 0 || standings.Length != 28 ||
            saved.Pairs.Any(p => p.First.HasValue || p.Second.HasValue) || await db.PlayersLeagues.AnyAsync(m => m.LeagueID == league.ID))
            throw new InvalidOperationException("Unexpected player association in isolated Development review.");
        await tx.CommitAsync();
        File.WriteAllText(Path.Combine(directory, "development-readback.json"), JsonSerializer.Serialize(new {
            database = target, leagueId = league.ID, league.LeagueName, league.IsActive, revision, sourceDigest = digest,
            assignments = saved.Weeks.Sum(w => w.Courts.Count), games = saved.Weeks.SelectMany(w => w.Courts).Sum(c => c.Games.Count(g => g != null)),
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
        Console.WriteLine($"{(created ? "Created" : "Verified")} isolated Development league {league.ID}, revision {revision}; backup verified.");
    }
}
