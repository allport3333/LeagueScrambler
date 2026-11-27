using System;

namespace Allport_s_League_Scrambler.Models
{
    public enum CasualSessionState : byte { Draft, Open, Closed, Finalized, Published, Cancelled }

    public sealed class CasualSession
    {
        public int Id { get; set; }
        public int LeagueId { get; set; }
        public string Name { get; set; }
        public DateOnly LocalDate { get; set; }
        public TimeOnly LocalTime { get; set; }
        public string TimeZone { get; set; }
        public CasualSessionState State { get; set; }
        public byte Scoring { get; set; }
        public string CoursePar { get; set; }
        public int MinimumParticipants { get; set; }
        public bool AllowGuests { get; set; }
        public Guid Version { get; set; }
    }

    public sealed class CasualParticipant
    {
        public int SessionId { get; set; }
        public int PlayerId { get; set; }
        public DateTimeOffset JoinedUtc { get; set; }
    }

    public sealed class CasualScore
    {
        public int SessionId { get; set; }
        public int PlayerId { get; set; }
        public int Position { get; set; }
        public int Value { get; set; }
        public int RecordedBy { get; set; }
        public DateTimeOffset UpdatedUtc { get; set; }
    }

    public sealed class CasualSessionAudit
    {
        public long Id { get; set; }
        public int SessionId { get; set; }
        public int UserId { get; set; }
        public DateTimeOffset CreatedUtc { get; set; }
        public string Action { get; set; }
        public string Detail { get; set; }
    }
}
