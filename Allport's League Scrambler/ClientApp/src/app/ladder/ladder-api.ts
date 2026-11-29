import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';

export interface LadderRules {
    courts: number;
    playersPerCourt: number;
    gamesPerCourt: number;
    target: number;
    margin: number;
    exchanges: number;
    restrictSubstitutes: boolean;
    requireAttendance: boolean;
    allowDeductions: boolean;
    creditSubstitutePoints: boolean;
}
export interface LadderCalendar {
    today: string;
    entries: {date:string;weekNumber:number | null;weekId:number | null;status:string;courts:number | null;unmatched:boolean}[];
}
export interface LadderPlayer { id: number; firstName: string; lastName: string; }
export interface LadderWeek { status?: string; id: number; weekNumber: number; gameDate: string; finalizedUtc: string | null; attendanceReviewedUtc?: string | null; }
export interface LadderSlot {
    playerId: number; playingPlayerId: number; subPlaying?: boolean; substituteName?: string | null; court: number; seat: number; deduction: number;
    deductionReason?: string | null; nextCourt?: number | null;
}
export interface LadderGame {
    court: number; number: number; teams: { first: number[]; second: number[] };
    firstScore: number | null; secondScore: number | null;
}
export interface LadderResult {
    playerId: number; playingPlayerId: number; rawPoints: number; deduction: number;
    adjustedPoints: number; usedSubstitute: boolean;
}
export interface LadderDetails {
    week: LadderWeek & { version: string };
    rules: LadderRules; slots: LadderSlot[]; players: LadderPlayer[]; games: LadderGame[];
    nextRules?: LadderRules;
    standingOverrides?: Record<number,number>;
    nextScheduledDate?: string | null;
    results: { number: number; results: LadderResult[] }[] | null; canManage: boolean;
}
export interface LadderHistory extends LadderResult {
    weekNumber: number; gameDate: string; court: number; nextCourt: number; seasonPoints: number; movementReason: string;
}
export interface LadderStanding {
    playerId: number; name: string; total: number; weeksPlayed: number; currentCourt: number;
    lastScore: number; promotions: number; relegations: number; substitutePercent: number | null; history: LadderHistory[];
}
export interface LadderRuleImpact {
    current: LadderRules; proposed: LadderRules; effectiveWeek: number; capacity: number; capacityChange: number;
    reassign: boolean; gamesToReplace: number; slotsToReplace: number; deductionsToClear: number; revision: string;
}
export interface LadderMove { playerId: number; from: number; to: number; reason?: string | null; }

@Injectable({providedIn:'root'})
export class LadderApi {
    constructor(private http: HttpClient) {}
    private url(id: number, path: string): string { return '/api/leagues/' + id + '/ladder' + path; }
    reviewStandings<T>(id:number, path:string) { return this.http.get<T>(this.url(id,path+'/review-standings')); }
    reviewHistory<T>(id:number, path:string) { return this.http.get<T>(this.url(id,path+'/review-history')); }
    calendar(id: number) { return this.http.get<LadderCalendar>(this.url(id,'/calendar')); }
    setup(id: number) {
        return this.http.get<{rules:LadderRules;preparedWeek?:number|null;configured:boolean;firstDate:string|null}>(this.url(id,'/setup'));
    }
    previewSetup(id: number, rules: LadderRules, applyPrepared: boolean) {
        return this.post<LadderRuleImpact>(id,'/setup/preview',{rules,applyPrepared});
    }
    saveSetup(id: number, rules: LadderRules, applyPrepared: boolean, revision: string) {
        return this.put(id,'/setup',{rules,applyPrepared,revision});
    }
    weeks(id: number) { return this.http.get<LadderWeek[]>(this.url(id,'')); }
    week(id: number, week: number) { return this.http.get<LadderDetails>(this.url(id,'/'+week)); }
    standings(id: number) { return this.http.get<LadderStanding[]>(this.url(id,'/standings')); }
    roster(id: number, date?: string) {
        return this.http.get<{players:LadderPlayer[];attended:number[]}>(this.url(id,'/roster'), {params:date ? {date} : {}});
    }
    post<T = unknown>(id: number, path: string, body: object) { return this.http.post<T>(this.url(id,path),body); }
    put<T = unknown>(id: number, path: string, body: object) { return this.http.put<T>(this.url(id,path),body); }
}
