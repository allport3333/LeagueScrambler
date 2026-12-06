using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;
using Allport_s_League_Scrambler.Models;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed record RatingEvent(string Id, string Name, string Format, string Sport, bool Combined = false);
public sealed record RatingParticipation(string Source, bool VerifiedSubstitute, int VacantPositions)
{
    public const string Lineup = "Recorded lineup";
    public const string Attendance = "Verified attendance";
    public const string Inferred = "Inferred from registered pair";
    public const string Unresolved = "Unresolved participation";
}

public sealed record RatingGame(string Id, RatingEvent Event, DateOnly Date, string Session, int[] A, int[] B,
    int? ScoreA, int? ScoreB, int? Target, bool Opponents, string[] Issues)
{
    public bool Eligible => Issues.Length == 0;
    [System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public RatingParticipation Participation { get; init; }
}

public sealed class RatingEvidence
{
    public SortedDictionary<int,string> Players { get; } = [];
    public Dictionary<(string,string),RatingEvent> Events { get; } = [];
    public List<RatingGame> Games { get; } = [];
    public List<(RatingEvent Event,string Source,string Reason)> Issues { get; } = [];
    private readonly Dictionary<string,int> identities = new(StringComparer.Ordinal);
    private readonly Dictionary<string,HashSet<string>> repeatedObservations = new(StringComparer.Ordinal);
    public DateOnly Cutoff { get; }
    public RatingEvidence(DateOnly cutoff) => Cutoff = cutoff;

    public RatingEvent Event(string id, string name, string format, string sport, bool combined = false)
    {
        var item = new RatingEvent(id,name,format,sport?.Trim(),combined);
        Events[(format,id)] = item;
        return item;
    }

    public void Record(RatingEvent item, string source, DateOnly date, string session, int[] a, int[] b,
        int? first, int? second, int? target = null, bool opponents = true, params string[] reasons)
        => RecordWithParticipation(item,source,date,session,a,b,first,second,target,opponents,null,reasons);

    internal void RecordWithParticipation(RatingEvent item, string source, DateOnly date, string session, int[] a, int[] b,
        int? first, int? second, int? target, bool opponents, RatingParticipation participation, params string[] reasons)
    {
        var issues = reasons.Where(x => x != null).ToList();
        if (string.IsNullOrWhiteSpace(item.Sport)) issues.Add("Sport unconfirmed");
        else if (!string.Equals(item.Sport,"Wallyball",StringComparison.OrdinalIgnoreCase)) issues.Add("Non-Wallyball");
        if (date == default || date > Cutoff) issues.Add("Missing or future game date");
        if (!opponents) issues.Add("Unverified opponents");
        if (first == null || second == null) issues.Add("Missing scores");
        if (first < 0 || second < 0 || first == 0 && second == 0) issues.Add("Invalid or unplayed score");
        if (a.Length == 0 || b.Length == 0) issues.Add("Unknown participation");
        var ids = a.Concat(b).ToArray();
        if (ids.Any(id => !Players.ContainsKey(id))) issues.Add("Unlinked player");
        if (ids.Where(id=>id>0).Distinct().Count() != ids.Count(id=>id>0)) issues.Add("Conflicting assignments");
        if (participation != null && issues.Any(IsParticipationIssue))
            participation = participation with { Source=RatingParticipation.Unresolved };
        var candidate=new RatingGame(source,item,date,session,a.Order().ToArray(),b.Order().ToArray(),first,second,target,
            opponents,issues.Distinct().Order(StringComparer.Ordinal).ToArray()) { Participation=participation };
        if (identities.TryAdd(source,Games.Count))
        {
            Games.Add(candidate);
            return;
        }

        int index=identities[source];
        var original=Games[index];
        const string conflict="Conflicting source observations";
        var sourceRecord=original with {Issues=original.Issues.Where(reason=>reason!=conflict).ToArray()};
        string firstVersion=JsonSerializer.Serialize(sourceRecord), nextVersion=JsonSerializer.Serialize(candidate);
        if (!repeatedObservations.TryGetValue(source,out var versions))
            repeatedObservations[source]=versions=new(StringComparer.Ordinal){firstVersion};
        if (!versions.Add(nextVersion)) Issues.Add((item,source,"Duplicate source observation"));
        if (versions.Count>1)
        {
            var representative=string.CompareOrdinal(nextVersion,firstVersion)<0 ? candidate : sourceRecord;
            Games[index]=representative with { Issues=representative.Issues.Append(conflict).Order(StringComparer.Ordinal).ToArray() };
        }
    }

    internal static bool IsParticipationIssue(string reason) => reason is "Unlinked player" or "Unknown participation" or
        "Conflicting assignments" or "Substitute identity unverified" or "Conflicting Rotating Pairs attendance" or
        "Historical pair membership unresolved" or "Overlapping Rotating Pairs appearances";

    public string SkillFingerprint()
    {
        var observations=Games.Where(g=>g.Eligible).OrderBy(g=>g.Id,StringComparer.Ordinal)
            .Select(g=>new {g.Id,g.Date,g.Session,g.A,g.B,g.ScoreA,g.ScoreB,g.Target});
        return Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new {Cutoff,observations})));
    }
    public string Fingerprint()
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { Cutoff,
            Events = Events.Values.OrderBy(e=>e.Id,StringComparer.Ordinal).ThenBy(e=>e.Format,StringComparer.Ordinal),
            Games = Games.OrderBy(g=>g.Id,StringComparer.Ordinal),
            Issues = Issues.OrderBy(i=>i.Source,StringComparer.Ordinal).ThenBy(i=>i.Reason,StringComparer.Ordinal)
                .Select(i=>new {i.Event,i.Source,i.Reason}) });
        return Convert.ToHexString(SHA256.HashData(bytes));
    }
}
