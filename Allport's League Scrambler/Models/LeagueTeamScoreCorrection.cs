using System;

namespace Allport_s_League_Scrambler.Models
{
    public class LeagueTeamScoreCorrection
    {
        public int Id { get; set; }
        public int ScheduleId { get; set; }
        public int ScoreId { get; set; }
        public int UserId { get; set; }
        public DateTime CorrectedUtc { get; set; }
        public int OriginalScore { get; set; }
        public int CorrectedScore { get; set; }
        public bool OriginalWonGame { get; set; }
        public bool CorrectedWonGame { get; set; }
    }
}
