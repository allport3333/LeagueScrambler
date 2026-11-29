using System;

namespace Allport_s_League_Scrambler.Models
{
    public sealed class LadderWeek
    {
        public int Id { get; set; }
        public int LeagueId { get; set; }
        public int WeekNumber { get; set; }
        public DateOnly GameDate { get; set; }
        public string TimeZone { get; set; }
        public string Rules { get; set; }
        public Guid Version { get; set; }
        public DateTimeOffset? AttendanceReviewedUtc { get; set; }
        public int? AttendanceReviewedBy { get; set; }
        public DateTimeOffset? FinalizedUtc { get; set; }
        public int? FinalizedBy { get; set; }
        public string MovementDecision { get; set; }
    }

    public sealed class LadderWeekSlot
    {
        public int WeekId { get; set; }
        public int PlayerId { get; set; }
        public int PlayingPlayerId { get; set; }
        public bool SubPlaying { get; set; }
        public string SubstituteName { get; set; }
        public int Court { get; set; }
        public int Seat { get; set; }
        public int Deduction { get; set; }
        public string DeductionReason { get; set; }
        public int? NextCourt { get; set; }
    }

    public sealed class LadderScoreCorrection
    {
        public int Id { get; set; }
        public int WeekId { get; set; }
        public int Court { get; set; }
        public int GameNumber { get; set; }
        public int ActorId { get; set; }
        public DateTimeOffset CorrectedUtc { get; set; }
        public string Reason { get; set; }
        public string Impact { get; set; }
    }

    public sealed class LadderGame
    {
        public int WeekId { get; set; }
        public int Court { get; set; }
        public int Number { get; set; }
        public string TeamIds { get; set; }
        public int? FirstScore { get; set; }
        public int? SecondScore { get; set; }
        public int? RecordedBy { get; set; }
        public DateTimeOffset? UpdatedUtc { get; set; }
    }
}
