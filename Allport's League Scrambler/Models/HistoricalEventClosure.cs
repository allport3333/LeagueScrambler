using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Allport_s_League_Scrambler.Models;

[Table("HistoricalEventClosure", Schema = "dbo")]
public sealed class HistoricalEventClosure
{
    public int Id { get; set; }
    public int LeagueId { get; set; }
    public bool WasActive { get; set; }
    [Required, MaxLength(12)] public string Status { get; set; }
    public bool KingQueenFinal { get; set; }
    [Required, MaxLength(500)] public string Reason { get; set; }
    [Required, MaxLength(128)] public string ChangedBy { get; set; }
    public DateTime ChangedUtc { get; set; }
}
