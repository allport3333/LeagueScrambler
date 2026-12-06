using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualBasic.FileIO;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

internal static class CourtAttendanceReview
{
    private const int League = 41;
    private const int Number = 1;
    private const string Date = "2026-12-02";
    private const string Slot = "19:00";
    private sealed record ReviewedMember(int PairId, int PlayerId, bool Played);

    internal static async Task Run(string[] args)
    {
        bool apply = args[0] == "--court-attendance-apply";
        if (args.Length != (apply ? 4 : 2))
            throw new ArgumentException("Use --court-attendance-preview <confirmed-csv> or --court-attendance-apply <confirmed-csv> <revision> <verified-backup>.");
        var bytes = File.ReadAllBytes(args[1]);
        var reviewed = ReadReview(bytes);
        var digest = Convert.ToHexString(SHA256.HashData(bytes));
        Environment.SetEnvironmentVariable("LEAGUESCRAMBLER_DB_CONNECTION", new SqlConnectionStringBuilder
        {
            DataSource = "lpc:localhost", InitialCatalog = "LeagueScrambler", IntegratedSecurity = true,
            TrustServerCertificate = true, ApplicationName = "Fall2026CourtAttendanceReview"
        }.ConnectionString);
        await using var db = new DataContext();
        var target = await db.Database.SqlQuery<string>($"SELECT CONVERT(nvarchar(128),SERVERPROPERTY('MachineName'))+'/'+DB_NAME() AS Value").SingleAsync();
        if (target != "DESKTOP-UN67OEK/LeagueScrambler") throw new InvalidOperationException("Unexpected attendance review database.");
        if (apply) await RegistrationReconciliation.VerifyBackup(db, args[3]);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        if (apply)
        {
            var resource = "LeagueScrambler:MatchupScores:" + League;
            await db.Database.ExecuteSqlInterpolatedAsync($@"DECLARE @result int;
                EXEC @result=sys.sp_getapplock @Resource={resource}, @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=5000;
                IF @result<0 THROW 51010,'League is busy',1;");
        }
        var league = await db.Leagues.AsNoTracking().SingleAsync(l => l.ID == League);
        var (revision, season) = await RotatingPairsStore.Read(db, League);
        if (league.Format != LeagueFormat.RotatingPairs || !league.IsActive || league.LeagueName != "Rotating Pairs Co Ed Wallyball Fall 2026" ||
            season.Settings.Starts != "2026-09-16") throw new InvalidOperationException("Unexpected production Rotating Pairs season.");
        var week = season.Weeks.Single(w => w.Date == Date && w.Status == "Complete");
        var court = week.Courts.Single(c => c.Number == Number && c.Slot == Slot);
        var ids = reviewed.Select(r => r.PlayerId).ToArray();
        int memberships = await db.PlayersLeagues.CountAsync(m => m.LeagueID == League && ids.Contains(m.PlayerID));
        var players = await db.Players.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id,p => p.IsMale);
        if (memberships != 8 || players.Count != 8) throw new InvalidOperationException("The eight reviewed identities must be registered in this league.");

        var scheduled = court.Seats.Select(seat =>
        {
            var source = season.ImportedRoster.GetValueOrDefault(seat.PairId);
            return seat with { First = seat.First ?? source?.First, Second = seat.Second ?? source?.Second };
        }).ToArray();
        if (scheduled.Length != 4 || scheduled.Any(seat => !seat.First.HasValue || !seat.Second.HasValue) ||
            !reviewed.Select(r => (r.PairId,r.PlayerId)).ToHashSet().SetEquals(scheduled.SelectMany(seat =>
                new[] { (seat.PairId,seat.First!.Value), (seat.PairId,seat.Second!.Value) })))
            throw new InvalidOperationException("Reviewed identities differ from the saved assignment and verified roster.");
        var vacant = reviewed.Single(member => !member.Played).PlayerId;
        bool MatchesReview() => court.Seats.SequenceEqual(scheduled) && court.MissedGames.Count == 8 &&
            reviewed.All(r => court.MissedGames.TryGetValue(r.PlayerId,out var missed) && missed.SequenceEqual(r.Played ? [] : Enumerable.Range(1,6))) &&
            court.Replacements is [{Player:null,FromGame:1,ThroughGame:6,Split:false} absence] && absence.Original == vacant;
        if (MatchesReview())
        {
            Console.WriteLine($"League {League} revision {revision}: the reviewed court already matches. No changes.");
            await tx.CommitAsync();
            return;
        }
        if (apply && int.Parse(args[2]) != revision) throw new InvalidOperationException("The league changed. Refresh the preview before applying.");
        if (court.SourceSheet != null || court.Games.Length != 6 ||
            court.Games.Any(g => g?.Kind != "Ordinary" || g.Left is not int left || g.Right is not int right ||
                Math.Min(left,right) < 0 || Math.Max(left,right) != week.Target || left == right) ||
            court.MissedGames.Count != 0 || court.UnlinkedAttendance?.Count > 0 || court.AttendanceMembers?.Count > 0 || court.Replacements.Count != 0)
            throw new InvalidOperationException("The court no longer matches the original six scored games with unchecked attendance.");
        foreach (var (date, otherCourt) in season.OverlappingCourts(week, Slot).Where(entry => entry.Court != court))
        {
            var otherWeek = season.Weeks.Single(w => w.Date == date);
            if (reviewed.Where(r => r.Played).Any(r => Enumerable.Range(0, otherCourt.Games.Length)
                .Any(i => season.Appearance(otherWeek, otherCourt, r.PlayerId, i) == true) ||
                otherCourt.Replacements.Any(sub => sub.Player == r.PlayerId)))
                throw new InvalidOperationException("The review conflicts with a player's other saved appearance.");
        }

        var standings = JsonSerializer.Serialize(season.Standings());
        var originalGames = JsonSerializer.Serialize(court.Games);
        var shape = court.Seats.Select(s => (s.PairId,s.Name,s.Division)).ToArray();
        var attendance = reviewed.ToDictionary(r => r.PlayerId,r => r.Played ? [] : Enumerable.Range(1,6).ToArray());
        var command = new PairsCommand { Action = "scores", Date = Date, Scores = [new(Number, Slot, court.Games.ToArray(), attendance)] };
        // Preserve the originally saved pair positions while identifying the two sides' verified scheduled players.
        court.Seats = scheduled;
        RotatingPairsOperations.Apply(season, command, players);
        // The organizer confirmed the absence and that the position stayed vacant, including for the scored games.
        court.Replacements.Add(new(vacant,null,1,6,"Organizer-confirmed absence with no substitute"));
        if (!MatchesReview() || originalGames != JsonSerializer.Serialize(court.Games) ||
            standings != JsonSerializer.Serialize(season.Standings()) || !shape.SequenceEqual(court.Seats.Select(s => (s.PairId,s.Name,s.Division))))
            throw new InvalidOperationException("The reviewed attendance must preserve assignments, scores and pair standings.");
        Console.WriteLine($"League {League} revision {revision}, {Date} {Slot} Court {Number}: seven players played all six games and one position was vacant. Scores and standings match.");
        if (apply)
        {
            var actor = await db.Database.SqlQuery<string>($"SELECT ORIGINAL_LOGIN() AS Value").SingleAsync();
            command.Action = "attendance-review";
            command.Reason = $"Organizer-confirmed {Date} {Slot} Court {Number}: seven played, one absent without substitute. Reviewed CSV SHA256 {digest}. Windows operator {actor}.";
            await RotatingPairsStore.Append(db, League, 0, revision+1, command, season);
        }
        await tx.CommitAsync();
        if (apply) Console.WriteLine($"Saved audited attendance revision {revision + 1}.");
    }

    private static ReviewedMember[] ReadReview(byte[] bytes)
    {
        using var parser = new TextFieldParser(new MemoryStream(bytes));
        parser.SetDelimiters(",");
        var header = parser.ReadFields();
        if (header == null || !header.SequenceEqual(new[] {"LeagueId","Date","Time","Court","PairId","Pair","PlayerId","Player","Games","Attendance","Replacement","Source","Status"}))
            throw new InvalidDataException("Expected the complete reviewed court CSV.");
        var rows = new List<ReviewedMember>();
        while (!parser.EndOfData)
        {
            var f = parser.ReadFields();
            if (f?.Length != header.Length || f[0] != League.ToString() || f[1] != Date || f[2] != Slot ||
                f[3] != Number.ToString() || f[8] != "1-6" || f[9] is not ("Played" or "Absent") ||
                !(f[10] == "None" || f[9] == "Played" && f[10].Length == 0) ||
                string.IsNullOrWhiteSpace(f[11]) || f[12] != "Confirmed for review")
                throw new InvalidDataException("Every position must explicitly describe attendance for all six games.");
            rows.Add(new(int.Parse(f[4]),int.Parse(f[6]),f[9]=="Played"));
        }
        if (rows.Count != 8 || rows.Select(r => r.PlayerId).Distinct().Count() != 8 || rows.Count(r => r.Played) != 7)
            throw new InvalidDataException("Expected seven verified players and one verified vacancy.");
        return rows.ToArray();
    }
}
