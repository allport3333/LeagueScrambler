using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;
using Allport_s_League_Scrambler.Models;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed record RatingEvent(string Id, string Name, string Format, string Sport, bool Combined = false);
public sealed record RatingGame(string Id, RatingEvent Event, DateOnly Date, string Session, int[] A, int[] B,
    int? ScoreA, int? ScoreB, int? Target, bool Opponents, string[] Issues)
{
    public bool Eligible => Issues.Length == 0;
}

public sealed class RatingEvidence
{
    public SortedDictionary<int,string> Players { get; } = [];
    public Dictionary<(string,string),RatingEvent> Events { get; } = [];
    public List<RatingGame> Games { get; } = [];
    public List<(RatingEvent Event,string Source,string Reason)> Issues { get; } = [];
    private readonly HashSet<string> identities = new(StringComparer.Ordinal);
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
    {
        if (!identities.Add(source)) throw new InvalidOperationException($"Duplicate normalized source identity {source}.");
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
        if (ids.Distinct().Count() != ids.Length) issues.Add("Conflicting assignments");
        Games.Add(new(source,item,date,session,a.Order().ToArray(),b.Order().ToArray(),first,second,target,
            opponents,issues.Distinct().Order(StringComparer.Ordinal).ToArray()));
    }

    public string Fingerprint()
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { Cutoff, Players,
            Events = Events.Values.OrderBy(e=>e.Id,StringComparer.Ordinal).ThenBy(e=>e.Format,StringComparer.Ordinal),
            Games = Games.OrderBy(g=>g.Id,StringComparer.Ordinal),
            Issues = Issues.OrderBy(i=>i.Source,StringComparer.Ordinal).ThenBy(i=>i.Reason,StringComparer.Ordinal)
                .Select(i=>new {i.Event,i.Source,i.Reason}) });
        return Convert.ToHexString(SHA256.HashData(bytes));
    }
}
