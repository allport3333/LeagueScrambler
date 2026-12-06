using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using Allport_s_League_Scrambler.Controllers;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;
using Allport_s_League_Scrambler.Services.Wallyball;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

internal static class RegistrationReconciliation
{
    private sealed record Position(int Rank, string Pair, int PairId, string PositionName, string Source,
        int? ExistingId, int? ResolvedId, string? ResolvedName, string Status, string Evidence);
    private sealed record Plan(string Catalog, int LeagueId, Position[] Positions, Dictionary<string, int[]> SharedRegistrations);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    internal static async Task Run(string[] args)
    {
        bool apply = args[0] == "--registration-apply";
        bool coverage = args[0] == "--registration-coverage";
        if (args.Length != (coverage ? 3 : apply ? 5 : 3) ||
            args[0] is not ("--registration-apply" or "--registration-preview" or "--registration-coverage"))
            throw new ArgumentException("Use --registration-preview <scope> <plan>, --registration-apply <scope> <plan> <revision> <backup>, or --registration-coverage <scope> <report>.");

        var (catalog, leagueId, leagueName) = args[1] switch
        {
            "production" => ("LeagueScrambler", 41, "Rotating Pairs Co Ed Wallyball Fall 2026"),
            "development" => ("LeagueScramblerDev", 521, "Fall 2026 Rotating Pairs Wallyball (Import Review)"),
            _ => throw new ArgumentException("Select the reviewed Development or production scope.")
        };
        Environment.SetEnvironmentVariable("LEAGUESCRAMBLER_DB_CONNECTION", new SqlConnectionStringBuilder
        {
            DataSource = "lpc:localhost", InitialCatalog = catalog, IntegratedSecurity = true,
            TrustServerCertificate = true, ApplicationName = "Fall2026RegistrationReconciliation",
            ApplicationIntent = coverage ? ApplicationIntent.ReadOnly : ApplicationIntent.ReadWrite
        }.ConnectionString);
        await using var db = new DataContext();
        var target = await db.Database.SqlQuery<string>($"SELECT CONVERT(nvarchar(128),SERVERPROPERTY('MachineName'))+'/'+DB_NAME() AS Value").SingleAsync();
        if (target != "DESKTOP-UN67OEK/" + catalog) throw new InvalidOperationException("Unexpected reconciliation database.");

        var planBytes = coverage ? null : File.ReadAllBytes(args[2]);
        var plan = planBytes == null ? null : JsonSerializer.Deserialize<Plan>(planBytes, Json);
        if (!coverage && (plan?.Catalog != catalog || plan.LeagueId != leagueId))
            throw new InvalidDataException("Plan catalog or league does not match the target.");
        int expectedRevision = apply ? int.Parse(args[3]) : 0;
        if (apply) await VerifyBackup(db, args[4]);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        if (apply)
        {
            var resource = "LeagueScrambler:MatchupScores:" + leagueId;
            await db.Database.ExecuteSqlInterpolatedAsync($@"DECLARE @result int;
                EXEC @result=sys.sp_getapplock @Resource={resource}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=5000;
                IF @result<0 THROW 51010,'League is busy',1;");
        }
        var league = await db.Leagues.AsNoTracking().SingleAsync(l => l.ID == leagueId);
        var (revision, season) = await RotatingPairsStore.Read(db, leagueId);
        int origins = await db.Database.SqlQuery<int>($"SELECT COUNT(*) AS Value FROM dbo.RotatingPairsRevision WHERE LeagueId={leagueId} AND Revision=1 AND Action='source-import'").SingleAsync();
        if (league.LeagueName != leagueName || league.Format != LeagueFormat.RotatingPairs || !league.IsActive ||
            season.Settings.Starts != "2026-09-16" || season.Settings.Ends != "2026-12-09" || season.Pairs.Count != 28 || origins != 1)
            throw new InvalidOperationException("Expected the active imported Fall 2026 season.");
        if (coverage)
        {
            await Coverage(db, season, leagueId, revision, args[2]);
            await tx.CommitAsync();
            return;
        }

        var positions = plan!.Positions;
        var groups = positions.GroupBy(p => p.PairId).ToArray();
        if (positions.Length != 56 || groups.Length != 28 || positions.Select(p => p.Source).Distinct().Count() != 54 ||
            !positions.Select(p => p.Rank).ToHashSet().SetEquals(Enumerable.Range(1, 28)) ||
            groups.Any(g => g.Count() != 2 || g.Select(p => (p.Rank, p.Pair)).Distinct().Count() != 1 ||
                !g.Select(p => p.PositionName).ToHashSet().SetEquals(["First", "Second"])))
            throw new InvalidDataException("Plan must account for all 56 positions and 28 source pairs.");
        var before = DevelopmentStage.CompetitionSnapshot(season);
        var standings = JsonSerializer.Serialize(season.Standings());
        var creations = positions.Where(p => p.Status == "Create").ToArray();
        var currentIds = season.Pairs.SelectMany(p => new[] {p.First, p.Second}).OfType<int>().ToHashSet();
        var existingIds = positions.Select(p => p.ResolvedId).OfType<int>().ToHashSet();
        var players = await db.Players.AsNoTracking()
            .Where(p => creations.Length != 0 || currentIds.Contains(p.Id) || existingIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        var created = await ResolveCreations(db, season, creations, players, apply, revision, expectedRevision);
        var ids = existingIds.Concat(created.Values.Select(p => p.Id)).Distinct().ToArray();
        foreach (var position in positions)
        {
            if (position.ResolvedId is not int id) continue;
            if (!players.TryGetValue(id, out var player) || (player.FirstName + " " + player.LastName).Trim() != position.ResolvedName ||
                string.IsNullOrWhiteSpace(position.Evidence) || position.Status is not ("Already Correct" or "Linked"))
                throw new InvalidDataException($"Review the verified profile for {position.Pair} {position.PositionName} in {catalog}.");
        }
        var repeatedNames = positions.GroupBy(p => p.Source).Where(g => g.Count() > 1).ToArray();
        if (plan.SharedRegistrations == null || !plan.SharedRegistrations.Keys.ToHashSet().SetEquals(repeatedNames.Select(g => g.Key)))
            throw new InvalidDataException("The shared registrations must be explicitly reviewed in the plan.");
        var shared = new HashSet<int>();
        foreach (var repeated in repeatedNames)
        {
            var pairIds = repeated.Select(p => p.PairId).ToHashSet();
            var sharedIds = repeated.Select(p => p.ResolvedId).Distinct().ToArray();
            if (pairIds.Count != 2 || repeated.Count() != 2 || !pairIds.SetEquals(plan.SharedRegistrations[repeated.Key]) || sharedIds.Length != 1)
                throw new InvalidDataException("The shared positions must use one reviewed permanent identity.");
            if (sharedIds[0] is int id) shared.Add(id);
        }
        if (positions.Where(p => p.ResolvedId.HasValue).GroupBy(p => p.ResolvedId).Any(g => g.Select(p => p.Source).Distinct().Count() > 1))
            throw new InvalidDataException("Different source identities cannot resolve to one profile.");
        var existingMembers = (await db.PlayersLeagues.Where(m => m.LeagueID == leagueId).ToListAsync()).ToDictionary(m => m.PlayerID);
        var genders = players.ToDictionary(p => p.Key, p => p.Value.IsMale);
        int linked = 0;
        foreach (var group in groups)
        {
            var pair = season.Pairs.Single(p => p.Id == group.Key && p.Active && p.Name == group.First().Pair);
            var first = group.Single(p => p.PositionName == "First");
            var second = group.Single(p => p.PositionName == "Second");
            bool createdFirst = created.TryGetValue(first, out var newFirst);
            bool createdSecond = created.TryGetValue(second, out var newSecond);
            int? firstId = createdFirst ? newFirst!.Id : SelectPlayer(pair.First, first);
            int? secondId = createdSecond ? newSecond!.Id : SelectPlayer(pair.Second, second);
            if (pair.First == firstId && pair.Second == secondId) continue;
            linked += (pair.First == firstId ? 0 : 1) + (pair.Second == secondId ? 0 : 1);
            if (createdFirst || createdSecond)
            {
                // Workbook positions establish the authorized pair. A newly created profile has unspecified gender.
                bool hadFormerMembers = season.FormerMembers.ContainsKey(pair.Id);
                RotatingPairsOperations.Apply(season, new PairsCommand { Action = "pair", Confirm = true,
                    Pair = pair with { First = firstId, Second = secondId } }, genders);
                if (!hadFormerMembers && season.FormerMembers[pair.Id].Length == 0) season.FormerMembers.Remove(pair.Id);
            }
            else RotatingPairsOperations.LinkVerifiedMembers(season, pair, firstId, secondId, genders, shared);
        }
        if (DevelopmentStage.CompetitionSnapshot(season) != before || standings != JsonSerializer.Serialize(season.Standings()))
            throw new InvalidOperationException("Unexpected change to competition records or standings.");
        int missingLeagueMemberships = ids.Count(id => !existingMembers.ContainsKey(id));
        int newProfiles = created.Count(entry => !currentIds.Contains(entry.Value.Id));
        Console.WriteLine($"{target}, league {leagueId}, revision {revision}: {newProfiles} new profiles, {linked} pair positions and {missingLeagueMemberships} league memberships to add.");
        if (apply && (linked != 0 || missingLeagueMemberships != 0))
        {
            if (expectedRevision != revision) throw new InvalidOperationException("Season changed. Review a fresh preview.");
            foreach (int id in ids) ScrambleDataController.EnsureExistingMembership(db, existingMembers, leagueId, id, 0);
            await db.SaveChangesAsync();
            var digest = Convert.ToHexString(SHA256.HashData(planBytes!));
            var actor = await db.Database.SqlQuery<string>($"SELECT ORIGINAL_LOGIN() AS Value").SingleAsync();
            await RotatingPairsStore.Append(db, leagueId, 0, revision + 1, new PairsCommand
            {
                Action = "link-roster",
                Reason = $"Fall 2026 Sign-ups: {newProfiles} profiles, {linked} positions and {missingLeagueMemberships} memberships. Reviewed plan SHA256 {digest}. Windows operator {actor}."
            }, season);
            Console.WriteLine($"Saved audited revision {revision + 1}.");
        }
        await tx.CommitAsync();
    }

    private static async Task<Dictionary<Position, Player>> ResolveCreations(DataContext db, RotatingPairsSeason season,
        Position[] creations, Dictionary<int, Player> players, bool apply, int revision, int expectedRevision)
    {
        if (creations.Select(p => PlayerNameMatches.Clean(p.Source)).Distinct(StringComparer.OrdinalIgnoreCase).Count() != creations.Length)
            throw new InvalidDataException("A new identity must have one reviewed creation entry.");
        var result = new Dictionary<Position, Player>();
        var pending = new List<Player>();
        int previewId = players.Keys.DefaultIfEmpty().Max();
        foreach (var position in creations)
        {
            var pair = season.Pairs.Single(p => p.Id == position.PairId && p.Active && p.Name == position.Pair);
            if (position.ExistingId != null || position.ResolvedId != null || string.IsNullOrWhiteSpace(position.Evidence))
                throw new InvalidDataException("Profile creation is available only for a reviewed vacant registration.");
            var names = PlayerNameMatches.Clean(position.Source).Split(' ', 2);
            if (names.Length != 2 || names.Any(n => n.Length is 0 or > 100))
                throw new InvalidDataException("Use the verified first and last name.");
            var matches = PlayerNameMatches.Find(names[0], names[1], players.Values.Concat(pending));
            int? current = position.PositionName == "First" ? pair.First : pair.Second;
            if (current.HasValue && matches.Count(m => m.Exact) == 1 && matches.Any(m => m.Exact && m.Id == current))
            {
                result.Add(position, players[current.Value]);
                continue;
            }
            if (current.HasValue || matches.Length != 0)
                throw new InvalidOperationException($"Review the existing profiles for {position.Source} before creating a player.");
            var player = new Player { FirstName = names[0], LastName = names[1], Gender = "Unspecified", IsSub = null };
            if (!apply) player.Id = ++previewId;
            pending.Add(player);
            result.Add(position, player);
        }
        if (apply && pending.Count != 0)
        {
            if (revision != expectedRevision) throw new InvalidOperationException("Season changed. Review a fresh preview.");
            db.Players.AddRange(pending);
            await db.SaveChangesAsync();
        }
        foreach (var player in pending) players.Add(player.Id, player);
        return result;
    }

    private static int? SelectPlayer(int? current, Position position)
    {
        if (current != position.ExistingId && (position.ResolvedId == null || current != position.ResolvedId) ||
            current.HasValue && position.ResolvedId.HasValue && current != position.ResolvedId)
            throw new InvalidOperationException($"Review the conflicting link for {position.Pair} {position.PositionName}.");
        return current ?? position.ResolvedId;
    }

    internal static async Task VerifyBackup(DataContext db, string backup)
    {
        int matches = await db.Database.SqlQuery<int>($@"SELECT COUNT(*) AS Value FROM msdb.dbo.backupset b
            JOIN msdb.dbo.backupmediafamily f ON f.media_set_id=b.media_set_id
            WHERE b.database_name=DB_NAME() AND b.database_guid=(SELECT database_guid FROM sys.database_recovery_status WHERE database_id=DB_ID())
            AND b.type='D' AND b.is_copy_only=1 AND b.has_backup_checksums=1 AND b.is_damaged=0
            AND b.backup_finish_date>=DATEADD(hour,-24,GETDATE()) AND f.physical_device_name={backup}").SingleAsync();
        if (matches != 1) throw new InvalidOperationException("Supply a recent verified full backup of this catalog.");
        await db.Database.ExecuteSqlInterpolatedAsync($"RESTORE VERIFYONLY FROM DISK={backup} WITH CHECKSUM");
    }

    private sealed record Published(long? RunId, string? Algorithm, DateOnly? Cutoff, string? Parameters);
    private sealed record PublishedGame(string SourceId, int PlayerId);

    private static async Task Coverage(DataContext db, RotatingPairsSeason season, int leagueId, int revision, string output)
    {
        var publication = await db.Database.SqlQuery<Published>($@"SELECT r.Id AS RunId,r.Algorithm,r.Cutoff,r.Parameters
            FROM dbo.WsrPublication p LEFT JOIN dbo.WsrRun r ON r.Id=p.PublishedRun WHERE p.Id=1").SingleAsync();
        var evidence = await RatingWorker.Read(db, publication.Cutoff ?? DateOnly.FromDateTime(DateTime.Today));
        string prefix = $"pairs/{leagueId}/";
        var savedGames = publication.RunId is long run ? await db.Database.SqlQuery<PublishedGame>($@"SELECT g.SourceId,p.PlayerId
            FROM dbo.WsrGame g JOIN dbo.WsrGamePlayer p ON p.RunId=g.RunId AND p.SourceId=g.SourceId
            WHERE g.RunId={run} AND g.SourceId LIKE {prefix + "%"}").ToListAsync() : [];
        var games = evidence.Games.Where(g => g.Id.StartsWith(prefix, StringComparison.Ordinal)).ToArray();
        var eligible = games.Where(g => g.Eligible).ToArray();
        var subjectIds = season.Pairs.SelectMany(p => new[] {p.First, p.Second}).OfType<int>()
            .Concat(eligible.SelectMany(g => g.A.Concat(g.B))).Concat(savedGames.Select(g => g.PlayerId)).Distinct().Order().ToArray();
        var savedDetails = publication.RunId is long currentRun ? await db.Database.SqlQuery<string>($@"SELECT Document AS Value
            FROM dbo.WsrPlayer WHERE RunId={currentRun}").ToListAsync() : [];
        var saved = savedDetails.Select(d => JsonSerializer.Deserialize<PlayerResult>(d, RatingWorker.Json)!.Standing)
            .ToDictionary(p => (p.Id, p.Model));
        var replay = publication.Algorithm == SkillModels.Version && publication.Parameters != null
            ? RatingPublication.Build(evidence, JsonSerializer.Deserialize<RatingParameters>(publication.Parameters, RatingWorker.Json)!) : null;
        var replayed = replay?.Players.Select(p => p.Standing).Where(p => subjectIds.Contains(p.Id)).ToDictionary(p => (p.Id, p.Model));
        var priorIds = savedGames.Select(g => g.SourceId).ToHashSet();
        var subjectGames = games.ToDictionary(g => g.Id);
        var publishedIssues = publication.RunId is long issueRun
            ? await db.Database.SqlQuery<string>($@"SELECT Source AS Value FROM dbo.WsrIssue
                WHERE RunId={issueRun} AND Source LIKE {prefix + "%"} AND Reason IN ('Unknown participation','Unlinked player')").ToListAsync()
            : [];

        var report = new
        {
            leagueId, revision, publication.RunId, publication.Algorithm, publication.Cutoff,
            pairs = season.Pairs.Count,
            recordedGames = games.Length, eligibleGames = eligible.Length,
            publishedGames = priorIds.Count, newlyEligible = eligible.Count(g => !priorIds.Contains(g.Id)),
            previouslyUnresolved = publishedIssues.Distinct().Count(source => subjectGames.TryGetValue(source,out var game) &&
                game.ScoreA.HasValue && game.ScoreB.HasValue),
            unresolved = games.Where(g => !g.Eligible && g.ScoreA.HasValue && g.ScoreB.HasValue)
                .Select(g => new {g.Id,g.Date,g.Issues}),
            participation = eligible.GroupBy(g => g.Participation?.Source).Select(g => new {source=g.Key,games=g.Count()}),
            verifiedSubstituteGames = eligible.Count(g => g.Participation?.VerifiedSubstitute==true),
            vacantPositionGames = eligible.Count(g => g.Participation?.VacantPositions>0),
            uniquePlayers = eligible.SelectMany(g=>g.A.Concat(g.B)).Distinct().Count(),
            replayedGamePredictions = replay?.Fit.Predictions.Keys.Count(key => key.StartsWith(prefix, StringComparison.Ordinal)),
            affected = replay?.Players.Select(p => p.Standing).GroupBy(p => p.Model).Select(model => new
            {
                model=model.Key,
                changedRatings=model.Count(p => saved.GetValueOrDefault((p.Id,p.Model))?.Rating is double before &&
                    p.Rating is double after && Math.Abs(before-after)>1e-7),
                newlyRated=model.Count(p => p.Rating.HasValue && saved.GetValueOrDefault((p.Id,p.Model))?.Rating==null),
                changedRanks=model.Count(p => p.Rank!=saved.GetValueOrDefault((p.Id,p.Model))?.Rank)
            }),
            exclusions = games.Where(g => !g.Eligible).GroupBy(g => string.Join(" + ", g.Issues)).Select(g => new { issue = g.Key, games = g.Count() }),
            dates = season.Weeks.OrderBy(w => w.Date).Select(w => new
            {
                w.Date, w.Status, courts = w.Courts.Count,
                scored = w.Courts.Sum(c => c.Games.Count(g => g?.Left != null && g.Right != null)),
                eligible = eligible.Count(g => g.Date.ToString("yyyy-MM-dd") == w.Date)
            }),
            players = subjectIds.Select(id => new
            {
                id, name = evidence.Players.GetValueOrDefault(id),
                published = savedGames.Count(g => g.PlayerId == id), eligible = eligible.Count(g => g.A.Contains(id) || g.B.Contains(id)),
                replayedRecord = replay?.Players.SingleOrDefault(p => p.Standing.Id==id && p.Standing.Model=="Current")
                    ?.Formats.SingleOrDefault(f=>f.Format=="Rotating Pairs"),
                currentRating = saved.GetValueOrDefault((id, "Current"))?.Rating, currentRank = saved.GetValueOrDefault((id, "Current"))?.Rank,
                careerRating = saved.GetValueOrDefault((id, "Career"))?.Rating, careerRank = saved.GetValueOrDefault((id, "Career"))?.Rank,
                replayCurrentRating = replayed?.GetValueOrDefault((id, "Current"))?.Rating, replayCurrentRank = replayed?.GetValueOrDefault((id, "Current"))?.Rank,
                replayCareerRating = replayed?.GetValueOrDefault((id, "Career"))?.Rating, replayCareerRank = replayed?.GetValueOrDefault((id, "Career"))?.Rank
            })
        };
        File.WriteAllText(output, JsonSerializer.Serialize(report, Json));
        Console.WriteLine($"League {leagueId} revision {revision}: {games.Length} game slots on scored courts, {eligible.Length} eligible, {report.publishedGames} published.");
    }
}
