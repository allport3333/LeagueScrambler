using System;
using System.ComponentModel.DataAnnotations;

namespace Allport_s_League_Scrambler.Pickup;

public sealed class PickupSeries
{
    public Guid Id { get; set; }
    public int OrganizerId { get; set; }
    public int? VenueId { get; set; }
    public int? LegacyLeagueId { get; set; }
    public string Name { get; set; }
    public string Sport { get; set; }
    public string Description { get; set; }
    public string TimeZone { get; set; }
    public int Weekday { get; set; }
    public TimeOnly? StartTime { get; set; }
    public DateOnly? EndDate { get; set; }
    public int DurationMinutes { get; set; }
    public string Status { get; set; }
    public bool RegistrationEnabled { get; set; } = true;
    public string DefaultsJson { get; set; }
    [ConcurrencyCheck] public int Version { get; set; }
}

public sealed class PickupSeriesPlayer
{
    public Guid SeriesId { get; set; }
    public int PlayerId { get; set; }
    [MaxLength(100)] public string DisplayName { get; set; }
    public bool HiddenFromDefaultSignIn { get; set; }
}

public sealed class PickupScoreRevision
{
    public Guid GameSetId { get; set; }
    public int Version { get; set; }
    public int ChangedBy { get; set; }
    public DateTimeOffset ChangedUtc { get; set; }
    public string PriorScoresJson { get; set; }
}

public sealed class PickupSeriesManager
{
    public Guid SeriesId { get; set; }
    public int AccountId { get; set; }
}
