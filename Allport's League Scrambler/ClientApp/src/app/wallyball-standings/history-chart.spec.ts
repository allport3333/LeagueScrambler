import { describe, expect, it } from 'vitest';
import { historyChart } from './history-chart';

const snapshot=(date:string,rating:number)=>({date,rating,deviation:110});
const dates=['2026-04-02','2026-04-09','2026-10-01'];
const history=[snapshot(dates[0],1600),snapshot(dates[1],1700),snapshot(dates[2],1650)];

describe('WSR history axes',()=>{
    it('spaces playing dates equally and keeps the same ratings and dates in calendar time',()=>{
        const peak=history[1];
        const playing=historyChart(history,dates,false,'Playing Dates',peak)!;
        const calendar=historyChart(history,dates,false,'Calendar Time',peak)!;
        expect(playing.points.map(p=>p.x)).toEqual([2,50,98]);
        expect(calendar.points[1].x).toBeLessThan(7);
        expect(calendar.points.map(p=>[p.date,p.rating])).toEqual(playing.points.map(p=>[p.date,p.rating]));
        expect(calendar.segments.map(s=>s.break)).toEqual([false,true]);
        expect(calendar.marker?.x).toBe(calendar.points[1].x);
        expect(playing.marker?.x).toBe(50);
    });
    it('uses the final published snapshot within a day and ignores off-day or undated observations',()=>{
        const points=[history[2],history[0],snapshot('',1800),history[1],snapshot(dates[0],1612),
            snapshot('2026-08-11',1710),snapshot('2026-12-05',1660)];
        const chart=historyChart(points,[...dates,dates[0]].reverse(),false,'Playing Dates',points[5])!;
        expect(chart.points.map(p=>p.rating)).toEqual([1612,1700,1650]);
        expect(chart.lastLabel).toBe(dates[2]);
        expect(chart.marker?.offDay).toBe(true);
        expect(chart.marker!.x).toBeGreaterThan(50);
        expect(chart.marker!.x).toBeLessThan(98);
        expect(chart.marker?.date).toBe('2026-08-11');
    });
    it('centers one playing date and annotates a later model peak without adding a playing date',()=>{
        const late=snapshot('2026-12-05',1800);
        const chart=historyChart([history[0],late],[dates[0]],false,'Playing Dates',late)!;
        expect(chart.points).toHaveLength(1);
        expect(chart.points[0].x).toBe(50);
        expect(chart.marker?.x).toBe(50);
        expect(chart.lastLabel).toBe(dates[0]);
        expect(historyChart(history,[],false,'Playing Dates')).toBeNull();
    });
    it('keeps real career cutoffs without inventing a career estimate for each game',()=>{
        const fits=[snapshot('2025-12-31',1510),snapshot('2026-10-15',1650),snapshot('2027-03-01',1640)];
        const played=['2025-11-05',...dates];
        for(const axis of ['Playing Dates','Calendar Time'] as const){
            const chart=historyChart(fits,played,true,axis,history[1])!;
            expect(chart.points.map(p=>[p.date,p.playedDate])).toEqual([[fits[0].date,played[0]],[fits[1].date,dates[2]]]);
            expect(chart.lastLabel).toBe(axis==='Playing Dates'?dates[2]:fits[1].date);
            expect(chart.marker).toBeUndefined();
        }
    });
    it('retains hundreds of distinct weekly observations and the published first peak date',()=>{
        const points=Array.from({length:320},(_,i)=>snapshot(new Date(Date.UTC(2020,0,1+7*i)).toISOString().slice(0,10),1620));
        const chart=historyChart(points,points.map(p=>p.date),false,'Playing Dates',points[0])!;
        expect(new Set(chart.points.map(p=>p.x)).size).toBe(320);
        expect(chart.marker?.date).toBe(points[0].date);
        expect(chart.high).toBeGreaterThan(chart.low);
    });
});
