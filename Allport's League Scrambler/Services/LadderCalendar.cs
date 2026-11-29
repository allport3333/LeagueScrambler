using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Controllers;
using Allport_s_League_Scrambler.Data;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Services
{
    internal static class LadderCalendar
    {
        internal sealed record Occurrence(DateOnly Date, bool Canceled, bool Skipped = false);

        internal static async Task<Occurrence[]> Read(DataContext db, int leagueId)
        {
            var dates = await db.LeagueSchedule.Where(game => game.LeagueId == leagueId)
                .Select(game => game.Date.Date).Distinct().ToListAsync();
            var canceled = new HashSet<DateTime>();
            var skipped = new HashSet<DateTime>();
            if (ScheduleManagementController.EventsExist(db))
            {
                var events = await db.LeagueScheduleEvent.Where(entry => entry.LeagueId == leagueId &&
                    (entry.DivisionKey == null || entry.DivisionKey == "") &&
                    (entry.EventType == "Ladder" || entry.EventType == "NoGames"))
                    .Select(entry => new { Date = entry.Date.Date, entry.EventType, entry.Title }).ToListAsync();
                canceled = events.Where(entry => entry.EventType == "NoGames").Select(entry => entry.Date).ToHashSet();
                skipped = events.Where(entry => entry.EventType == "NoGames" && entry.Title == "Skipped Ladder night").Select(entry => entry.Date).ToHashSet();
                dates.AddRange(events.Where(entry => entry.EventType == "Ladder").Select(entry => entry.Date));
            }
            return dates.Concat(canceled).Distinct().Order().Select(date => new Occurrence(DateOnly.FromDateTime(date), canceled.Contains(date), skipped.Contains(date))).ToArray();
        }

        internal static async Task<DateOnly?> Next(DataContext db, int leagueId, DateOnly? after = null) =>
            (await Read(db, leagueId)).Where(day => !day.Canceled && (after == null || day.Date > after))
                .Select(day => (DateOnly?)day.Date).FirstOrDefault();
    }
}
