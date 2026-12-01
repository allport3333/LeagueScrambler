using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Allport_s_League_Scrambler.Models;

[Table("HistoricalActivityClassification", Schema = "dbo")]
public sealed class HistoricalActivityClassification
{
    public int Id { get; set; }
    public int LeagueId { get; set; }
    public int OriginalType { get; set; }
    public int ActivityType { get; set; }
    [Required, MaxLength(400)] public string Reason { get; set; }
    [Required, MaxLength(128)] public string ChangedBy { get; set; }
    public DateTime ChangedUtc { get; set; }
}
