using System.Text.Json;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;

internal static class ReviewedRoster
{
    internal sealed record Member(string Source, string? FullName, int? DevelopmentId, int? ProductionId, string[]? SharedPairs);
    internal sealed record Mapping(string Name, string Division, Member[] Members);
    internal static Mapping[] Read(string directory) => JsonSerializer.Deserialize<Mapping[]>(
        File.ReadAllText(Path.Combine(directory, "identity-mapping.json")), new JsonSerializerOptions(JsonSerializerDefaults.Web))
        ?? throw new InvalidDataException("Missing reviewed roster.");

    internal static void Apply(RotatingPairsSeason season, Mapping[] rows, Dictionary<int, Player> players)
    {
        if (rows.Length != season.Pairs.Count || rows.Select(r => r.Name).Distinct().Count() != rows.Length ||
            rows.Any(r => r.Members.Length != 2)) throw new InvalidDataException("Incomplete source roster.");
        var genders = players.ToDictionary(entry => entry.Key, entry => entry.Value.IsMale);
        var shared = new HashSet<int>();
        foreach (var group in rows.SelectMany(row => row.Members.Select(member => (row.Name, Member:member)))
            .Where(x => x.Member.DevelopmentId.HasValue).GroupBy(x => x.Member.DevelopmentId!.Value).Where(group => group.Count() > 1))
        {
            var names = group.Select(x => x.Name).ToHashSet();
            if (names.Count != group.Count() || group.Any(x => x.Member.SharedPairs == null || !names.SetEquals(x.Member.SharedPairs)) ||
                group.Select(x => x.Member.ProductionId).Distinct().Count() != 1)
                throw new InvalidDataException("Duplicate identity without organizer approval for these exact pairs.");
            shared.Add(group.Key);
        }
        foreach (var row in rows)
        {
            var index = season.Pairs.FindIndex(p => p.Name == row.Name);
            if (index < 0) throw new InvalidDataException("Unknown permanent pair.");
            var pair = season.Pairs[index];
            if (row.Division != season.Division(pair.Id, "9999-12-31") || string.Join("/", row.Members.Select(m => m.Source)) != pair.Name)
                throw new InvalidDataException("Different pair or division.");
            foreach (var member in row.Members.Where(m => m.DevelopmentId.HasValue))
            {
                int id = member.DevelopmentId!.Value;
                if (!member.ProductionId.HasValue || !players.TryGetValue(id, out var player) ||
                    (player.FirstName + " " + player.LastName).Trim() != member.FullName)
                    throw new InvalidDataException("Identity differs from the reviewed Development mapping.");
            }
            var a = row.Members[0]; var b = row.Members[1];
            RotatingPairsOperations.LinkVerifiedMembers(season, pair, a.DevelopmentId, b.DevelopmentId, genders, shared);
            season.ImportedRoster[pair.Id] = new(a.Source, b.Source, a.DevelopmentId, b.DevelopmentId);
        }
    }
}
