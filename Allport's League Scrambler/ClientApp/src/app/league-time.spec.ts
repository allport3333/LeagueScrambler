import { easternDay, easternTimeRange, easternTimestamp, formatCalendarDate, formatScheduleClockText, parseWallTimes, wallTime } from './league-time';

describe('League time presentation', () => {
    it('round-trips saved wall times without a date or timezone conversion', () => {
        for (const [stored, display] of [['00:00','12:00 AM'],['09:00','9:00 AM'],['12:00','12:00 PM'],['19:00','7:00 PM'],['20:30','8:30 PM']]) {
            expect(wallTime(stored)).toBe(display);
            expect(parseWallTimes(display)).toEqual([stored]);
        }
        expect(parseWallTimes(' 7:00 pm, 20:30 ')).toEqual(['19:00', '20:30']);
        for (const value of ['', '13:00 PM', '7:60 PM', '24:00', '7:00 PM,']) expect(parseWallTimes(value)).toBeNull();
        expect(formatScheduleClockText('Court 1 at 19:00 on 2026-12-02')).toBe('Court 1 at 7:00 PM on 2026-12-02');
        expect(formatScheduleClockText('Held court 1 at 19:00: review the 8:30 PM court.')).toBe('Held court 1 at 7:00 PM: review the 8:30 PM court.');
    });

    it('preserves calendar dates and resolves audit instants using Eastern daylight saving rules', () => {
        expect(easternDay('2026-12-02')).toBe('2026-12-02');
        expect(formatCalendarDate('2026-12-02')).toContain('Dec 2, 2026');
        expect(easternDay('2026-12-03T00:30:00Z')).toBe('2026-12-02');
        expect(easternTimestamp('2026-12-03T00:30:00')).toContain('7:30 PM EST');
        expect(easternTimestamp('2026-07-03T00:30:00Z')).toContain('8:30 PM EDT');
        expect(easternTimestamp('2026-03-08T06:59:00Z')).toContain('1:59 AM EST');
        expect(easternTimestamp('2026-03-08T07:00:00Z')).toContain('3:00 AM EDT');
        expect(easternTimestamp('2026-11-01T05:30:00Z')).toContain('1:30 AM EDT');
        expect(easternTimestamp('2026-11-01T06:30:00Z')).toContain('1:30 AM EST');
        expect(easternTimestamp('2026-11-01T02:30:00-04:00')).toContain('1:30 AM EST');
        expect(easternTimeRange('2026-11-01T05:30:00Z','2026-11-01T06:30:00Z')).toMatch(/1:30 AM EDT.*1:30 AM EST/);
    });
});
