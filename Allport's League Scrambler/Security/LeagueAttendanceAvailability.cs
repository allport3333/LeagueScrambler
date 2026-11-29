using System;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Services;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Security
{
    public record LeagueAttendanceAvailability(string Mode, string Reason, string Period, string AttendanceDate)
    {
        public const string SettingName = "attendanceOverride";
        public bool Locked => Reason != null;

        public static async Task<DateTime> LocalNow(DataContext context, int leagueId, DateTime utcNow)
        {
            var zone = await context.EventFacilities.Where(link => link.LeagueId == leagueId &&
                link.League.Format == LeagueFormat.IndividualLadder).Select(link => link.Venue.TimeZone).FirstOrDefaultAsync();
            if (!string.IsNullOrWhiteSpace(zone) && TimeZoneInfo.TryFindSystemTimeZoneById(zone, out var timeZone))
                return TimeZoneInfo.ConvertTimeFromUtc(utcNow, timeZone);
            return AttendanceRules.EasternNow(utcNow);
        }

        public static async Task<LeagueAttendanceAvailability> Read(DataContext context, int leagueId, DateTime now)
        {
            var settings = await context.LeagueSettings.Where(s => s.LeagueId == leagueId &&
                (s.SettingName == "dayOfLeague" || s.SettingName == SettingName))
                .OrderBy(s => s.LeagueSettingsId).ToListAsync();
            var day = settings.FirstOrDefault(s => s.SettingName == "dayOfLeague")?.SettingValue;
            var saved = settings.FirstOrDefault(s => s.SettingName == SettingName)?.SettingValue;
            // Historical locks have no period. Preserve them until an administrator changes the mode.
            var legacyLock = saved == null && await context.LeagueSignInLocked
                .AnyAsync(s => s.LeagueId == leagueId && s.SignInLocked);
            var fallback = Resolve(day, saved, legacyLock, now);
            if (!await context.Leagues.AnyAsync(league => league.ID == leagueId && league.Format == LeagueFormat.IndividualLadder))
                return fallback;

            var calendar = await LadderCalendar.Read(context, leagueId);
            var prepared = await context.LadderWeeks.Where(week => week.LeagueId == leagueId)
                .Select(week => week.GameDate).ToArrayAsync();
            if (calendar.Length == 0 && prepared.Length == 0) return fallback;

            var today = DateOnly.FromDateTime(now);
            var next = calendar.Where(entry => !entry.Canceled).Select(entry => entry.Date).Concat(prepared)
                .Where(date => date >= today).Order().Select(date => (DateOnly?)date).FirstOrDefault();
            var period = next?.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) ?? fallback.Period;
            if (saved == period + ":open") return new("open", null, period, fallback.AttendanceDate);
            if (saved == period + ":locked" || legacyLock)
                return new("locked", "An administrator has locked league night sign in.", period, fallback.AttendanceDate);
            return new("automatic", next == today ? null : "Sign in is available on scheduled Ladder nights.", period, fallback.AttendanceDate);
        }

        public static LeagueAttendanceAvailability Resolve(string configuredDay, string saved, bool legacyLock, DateTime now)
        {
            // Scope a manual decision through the next league day, including that day.
            // Without a configured weekday, use the Sunday boundary and keep Automatic closed.
            var weekday = Enum.GetNames<DayOfWeek>().FirstOrDefault(day =>
                string.Equals(day, configuredDay, StringComparison.OrdinalIgnoreCase));
            var leagueDay = weekday == null ? DayOfWeek.Sunday : Enum.Parse<DayOfWeek>(weekday);
            var offset = ((int)leagueDay - (int)now.DayOfWeek + 7) % 7;
            var period = now.Date.AddDays(offset).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
            var date = now.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
            if (saved == period + ":open")
                return new("open", null, period, date);
            if (saved == period + ":locked" || (saved == null && legacyLock))
                return new("locked", AttendanceRules.UnavailableReason(true, true, configuredDay, now), period, date);
            return new("automatic", AttendanceRules.UnavailableReason(true, false, configuredDay, now), period, date);
        }
    }
}
