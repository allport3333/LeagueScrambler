export interface SkillSnapshot { date: string; rating: number; deviation: number; }
export interface ChartPeak { date: string | null; rating: number; }
export type HistoryAxis = 'Playing Dates' | 'Calendar Time';

const millisecondsPerDay = 86400000;
const seasonalBreakDays = 42;
const dayNumber = (date: string) => Date.parse(date + 'T00:00:00Z') / millisecondsPerDay;
const isoDate = (day: number) => new Date(day * millisecondsPerDay).toISOString().slice(0, 10);

function horizontalPosition(value: number, start: number, end: number) {
    return start === end ? 50 : 2 + 96 * (value - start) / (end - start);
}

export function historyChart(history: SkillSnapshot[], playingDates: string[], career: boolean,
    axis: HistoryAxis, peak?: ChartPeak) {
    const days = [...new Set(playingDates.map(dayNumber).filter(Number.isFinite))].sort((a, b) => a - b);
    // A publication stores snapshots in calculation order. The last on a date is its closing estimate.
    const closing = new Map<number, SkillSnapshot>();
    for (const snapshot of history) {
        const day = dayNumber(snapshot.date);
        if (Number.isFinite(day)) closing.set(day, snapshot);
    }

    const observations = [];
    let played = -1;
    for (const [day, snapshot] of [...closing].sort(([a], [b]) => a - b)) {
        const previous = played;
        while (played + 1 < days.length && days[played + 1] <= day) played++;
        // A sparse career fit covers a period. Keep its real cutoff and its last actual game.
        if (played < 0 || (career ? played === previous : days[played] !== day)) continue;
        observations.push({ ...snapshot, day, index: played, playedDay: days[played] });
    }
    if (!observations.length) return null;

    const first = observations[0];
    const last = observations[observations.length - 1];
    const calendar = axis === 'Calendar Time';
    const peakDay = peak?.date && !career ? dayNumber(peak.date) : NaN;
    const hasPeak = Number.isFinite(peakDay);
    const start = hasPeak ? Math.min(first.day, peakDay) : first.day;
    const end = hasPeak ? Math.max(last.day, peakDay) : last.day;
    const x = (day: number, index: number) => calendar
        ? horizontalPosition(day, start, end)
        : horizontalPosition(index, first.index, last.index);

    const ratings = observations.map(p => p.rating);
    if (hasPeak) ratings.push(peak!.rating);
    const min = Math.min(...ratings);
    const max = Math.max(...ratings);
    const padding = Math.max(5, (max - min) * 0.06);
    const low = Math.floor((min - padding) / 10) * 10;
    const high = Math.ceil((max + padding) / 10) * 10;
    const y = (rating: number) => 100 * (high - rating) / (high - low);
    const points = observations.map(p => ({
        ...p, x: x(p.day, p.index), y: y(p.rating), playedDate: isoDate(p.playedDay)
    }));
    const segments = points.slice(1).map((to, i) => {
        const from = points[i];
        const hasBreak = calendar && days.slice(from.index + 1, to.index + 1)
            .some((day, j) => day - days[from.index + j] >= seasonalBreakDays);
        return { from, to, break: hasBreak };
    });

    let marker;
    if (hasPeak && peak) {
        // An off-day peak is an annotation between games. Beyond the last game it stays at the boundary.
        const next = days.findIndex(day => day >= peakDay);
        let index = next < 0 ? last.index : next;
        if (next > 0 && days[next] !== peakDay) {
            index = next - 1 + (peakDay - days[next - 1]) / (days[next] - days[next - 1]);
        }
        const boundedIndex = Math.min(last.index, Math.max(first.index, index));
        marker = { ...peak, x: x(peakDay, boundedIndex), y: y(peak.rating), offDay: !days.includes(peakDay) };
    }
    return {
        points, byDate: new Map(points.map(p => [p.date, p])), segments, marker, low, high, last,
        firstLabel: isoDate(calendar ? start : first.playedDay),
        lastLabel: isoDate(calendar ? end : last.playedDay)
    };
}
