import { Pipe, PipeTransform } from '@angular/core';

export const easternTimeZone = 'America/New_York';

const clockOptions = { hour: 'numeric', minute: '2-digit', hour12: true } as const;
const easternClock = new Intl.DateTimeFormat('en-US', { timeZone: easternTimeZone, ...clockOptions });
const easternClockWithZone = new Intl.DateTimeFormat('en-US', { timeZone: easternTimeZone, ...clockOptions, timeZoneName: 'short' });
const easternDateTime = new Intl.DateTimeFormat('en-US', { timeZone: easternTimeZone, year: 'numeric', month: 'short', day: 'numeric', ...clockOptions, timeZoneName: 'short' });
const easternDateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: easternTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const calendarDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
const calendarKey = /^\d{4}-\d{2}-\d{2}$/;
const localDateKeys = new Map([[easternTimeZone, easternDateKey]]);

/** Normalize typed Eastern wall time for the existing HH:mm schedule APIs. */
export function parseWallTime(value?: string | null): string | null {
    const match = value?.trim().match(/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(?:\s*([AP]M))?$/i);
    if (!match) return null;
    const [, hours, minutes, period] = match;
    let hour = Number(hours);
    if (period) {
        if (hour < 1 || hour > 12) return null;
        hour = hour % 12 + (period.toUpperCase() === 'PM' ? 12 : 0);
    } else if (hour > 23) return null;
    return String(hour).padStart(2, '0') + ':' + minutes;
}

/** A scheduled clock time, with no date or time-zone conversion. */
export function wallTime(value?: string | null): string {
    const time = parseWallTime(value);
    if (!time) return value ?? '';
    const hour = Number(time.slice(0, 2));
    return (hour % 12 || 12) + ':' + time.slice(3) + (hour < 12 ? ' AM' : ' PM');
}

export function wallTimes(values: string[]): string {
    return values.map(wallTime).join(', ');
}

export function parseWallTimes(value: string): string[] | null {
    const times = value.split(',').map(parseWallTime);
    return times.every(time => time !== null) ? times : null;
}

/** Audit values may omit the offset in JSON even though the source column stores UTC. */
function utcInstant(value: string | Date): Date {
    if (typeof value !== 'string') return value;
    return new Date(/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(value) ? value + 'Z' : value);
}

export function easternDay(value: string | Date = new Date()): string {
    return calendarDayInZone(value, easternTimeZone);
}

export function calendarDayInZone(value: string | Date, zone: string): string {
    if (typeof value === 'string' && calendarKey.test(value)) return value;
    if (!localDateKeys.has(zone)) {
        try { localDateKeys.set(zone, new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })); }
        catch { localDateKeys.set(zone, easternDateKey); }
    }
    return localDateKeys.get(zone).format(utcInstant(value));
}

export function formatCalendarDate(value: string): string {
    return calendarKey.test(value) ? calendarDate.format(new Date(value + 'T00:00:00Z')) : value;
}

export function easternTimestamp(value?: string | Date | null): string {
    if (!value) return '';
    if (typeof value === 'string' && calendarKey.test(value)) return formatCalendarDate(value);
    const instant = utcInstant(value);
    return Number.isNaN(instant.getTime()) ? '' : easternDateTime.format(instant);
}

export function easternTimeRange(start: string, end: string): string {
    const first = utcInstant(start);
    const last = utcInstant(end);
    const crossesDate = easternDay(first) !== easternDay(last);
    const abbreviation = (instant: Date) => easternClockWithZone.formatToParts(instant).find(part => part.type === 'timeZoneName')?.value;
    const crossesOffset = abbreviation(first) !== abbreviation(last);
    const date = formatCalendarDate(easternDay(first));
    return crossesDate || crossesOffset ? easternTimestamp(first) + ' to ' + easternTimestamp(last) :
        date + ', ' + easternClock.format(first) + ' to ' + easternClockWithZone.format(last);
}

export function formatScheduleClockText(message: string): string {
    return message.replace(/(?<![\w:])(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?!\w|:\d|\s*[AP]M\b)/gi, wallTime);
}

@Pipe({ name: 'wallTime' })
export class WallTimePipe implements PipeTransform {
    transform(value: string | null | undefined): string { return wallTime(value); }
}

@Pipe({ name: 'easternTimestamp' })
export class EasternTimestampPipe implements PipeTransform {
    transform(value: string | Date | null | undefined): string { return easternTimestamp(value); }
}
