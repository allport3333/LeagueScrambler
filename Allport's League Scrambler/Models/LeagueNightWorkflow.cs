using System;

namespace Allport_s_League_Scrambler.Models
{
    public class LeagueNightWorkflow
    {
        public int LeagueId { get; set; }
        public string Activity { get; set; }
        public DateTime Date { get; set; }
        public int Step { get; set; }
        public Guid Version { get; set; }
        public string Configuration { get; set; }
        public DateTimeOffset? CompletedUtc { get; set; }
    }

    public class LeagueNightScramble
    {
        public int LeagueId { get; set; }
        public string Activity { get; set; }
        public DateTime Date { get; set; }
        public Guid RequestId { get; set; }
        public int ScrambleNumber { get; set; }
        public int ExpectedRounds { get; set; }
        public Guid? VersionAfterSave { get; set; }
    }
}
