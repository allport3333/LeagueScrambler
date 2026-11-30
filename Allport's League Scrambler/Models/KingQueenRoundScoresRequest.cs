using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Allport_s_League_Scrambler.Models
{
    public class KingQueenRoundScoresRequest
    {
        public List<KingQueenRoundScores> ExpectedNightScores { get; set; }
        public List<KingQueenRoundScores> RoundScores { get; set; }
        public List<KingQueenPlayer> KingQueenPlayers { get; set; }
    }
}
