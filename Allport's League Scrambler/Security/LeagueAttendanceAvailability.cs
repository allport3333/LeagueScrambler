using System;
using System.Linq;
using System.Globalization;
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

        public static bool TryDate(string value, out DateTime date) =>
            DateTime.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date) &&
            date.Year >= 1753 && date.Year < 9999;

        public static async Task<string[]> ScheduledDates(DataContext context, int leagueId)
        {
            var format = await context.Leagues.Where(league => league.ID == leagueId)
                .Select(league => league.Format).FirstOrDefaultAsync();
            if (format == LeagueFormat.RotatingPairs)
            {
                var (_, season) = await RotatingPairsStore.Read(context, leagueId);
                return season.Settings.SignIn ? season.Weeks.Where(w => w.Status == "Published").Select(w => w.Date).Order().ToArray() : [];
            }
            if (format == LeagueFormat.IndividualLadder)
                return (await LadderCalendar.Read(context, leagueId)).Where(entry => !entry.Canceled)
                    .Select(entry => entry.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).Distinct().Order().ToArray();

            var dates = await context.LeagueSchedule.Where(game => game.LeagueId == leagueId)
                .Select(game => game.Date.Date).Distinct().ToListAsync();
            if (Controllers.ScheduleManagementController.EventsExist(context))
            {
                var blocked = await context.LeagueScheduleEvent.Where(entry => entry.LeagueId == leagueId &&
                    entry.EventType == "NoGames" && (entry.DivisionKey == null || entry.DivisionKey == ""))
                    .Select(entry => entry.Date.Date).ToListAsync();
                dates = dates.Except(blocked).ToList();
            }
            return dates.Order().Select(date => date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)).ToArray();
        }

        public static async Task<LeagueAttendanceAvailability> ForDate(DataContext context, int leagueId,
            DateTime now, DateTime date, bool canManage)
        {
            if (await context.Leagues.AnyAsync(l => l.ID == leagueId && l.Format == LeagueFormat.RotatingPairs))
            {
                var (_, season) = await RotatingPairsStore.Read(context, leagueId);
                var selected = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                bool available = season.Settings.SignIn && season.Weeks.Any(w => w.Date == selected && w.Status == "Published");
                return new("dated", !available ? "Sign in requires an enabled, published Rotating Pairs week." :
                    canManage || date.Date == now.Date ? null : "An organizer can update attendance for this date.", selected, selected);
            }
            if (now.Date == date.Date) return await Read(context, leagueId, now);
            var day = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            return new("dated", canManage ? null : "An organizer can update attendance for this date.", day, day);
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
            var format = await context.Leagues.Where(l => l.ID == leagueId).Select(l => l.Format).FirstOrDefaultAsync();
            if (format == LeagueFormat.RotatingPairs)
                return await ForDate(context, leagueId, now, now.Date, false);
            if (format != LeagueFormat.IndividualLadder)
            {
                if (fallback.Mode != "automatic") return fallback;
                var dates = await ScheduledDates(context, leagueId);
                if (dates.Length == 0) return fallback;
                return fallback with { Reason = dates.Contains(fallback.AttendanceDate)
                    ? null : "Sign in is available on scheduled league nights." };
            }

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
