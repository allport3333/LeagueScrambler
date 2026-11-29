import { ChangeDetectionStrategy, Component, DestroyRef, Injectable, inject, Input, Output, EventEmitter, OnInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LadderApi, LadderDetails } from './ladder-api';
import { injectConfirmation } from '../confirmation-dialog';
import { protectPendingWork } from '../pwa/pending-work.service';

interface ReviewSlot {
    playerId:number; court:number; seat:number; nextCourt:number|null; deduction:number; subPlaying:boolean; substituteName:string|null;
}
interface ReviewPreview {
    previewToken:string;
    regeneratedCourts:number[];
    differences:{before:ReviewSlot;after:ReviewSlot;beforeNight?:number;afterNight?:number;seasonChange?:number}[];
    standingOverrides?:Record<number,number>;
    downstream:{weekNumber:number;hasGames:boolean;hasScores:boolean;finalizedUtc?:string}[];
}
interface AuditRow { id:number; actorId:number; recordedUtc:string; reason:string; kind:string; appliedVersion:string; beforeState:string; afterState:string; }
interface ScoreAudit { id:number; actorId:number; correctedUtc:string; reason:string; court:number; gameNumber:number; }
interface WeekStandings {
    courts:{number:number;rows:{playerId:number;adjustedPoints:number;rank:number;calculatedRank:number;rankOverridden:boolean;
        calculatedCourt?:number;recordedCourt?:number;movementOverridden:boolean}[]}[];
    explanation?:string;
}
interface AuditHistory { entries:AuditRow[]; scores:ScoreAudit[]; }

@Injectable()
export class LadderCorrectionDraft {
    canLeave: () => boolean | Promise<boolean> = () => true;
}

@Component({
    selector:'app-ladder-week-review', changeDetection:ChangeDetectionStrategy.Eager, imports:[DatePipe,FormsModule],
    styleUrl:'./ladder.component.css', templateUrl:'./ladder-week-review.component.html'
})
export class LadderWeekReviewComponent implements OnInit {
    @Input({required:true}) leagueId!:number;
    @Input({required:true}) details!:LadderDetails;
    @Input() standingsOnly = false;
    @Output() saved = new EventEmitter<void>();
    kind = 'participation';
    playerId = 0;
    otherId = 0;
    deduction = 0;
    subPlaying = false;
    substituteName = '';
    reason = '';
    reverseId = 0;
    busy = false;
    error = '';
    notice = '';
    history?: AuditHistory;
    standings?: WeekStandings;
    preview?: ReviewPreview;
    private reviewed?: ReturnType<LadderWeekReviewComponent['payload']>;
    private readonly confirm = injectConfirmation();
    constructor(private api:LadderApi) {
        protectPendingWork(() => this.dirty);
        const draft = inject(LadderCorrectionDraft,{optional:true});
        if (draft) {
            const guard = () => !this.dirty || this.confirm({title:'Discard correction draft?',
                message:'The reviewed correction has not been saved.',action:'Discard Draft',tone:'danger'});
            draft.canLeave = guard;
            inject(DestroyRef).onDestroy(() => { if (draft.canLeave === guard) draft.canLeave = () => true; });
        }
    }
    ngOnInit():void {
        if (this.standingsOnly) this.api.reviewStandings<WeekStandings>(this.leagueId,this.path).subscribe({
            next: result => this.standings = result, error: error => this.fail(error)
        });
        else void this.loadHistory();
    }
    private get path():string { return '/'+this.details.week.id; }
    get hasScores():boolean { return this.details.games.some(g=>g.firstScore!=null || g.secondScore!=null); }
    get dirty():boolean { return !!(this.playerId || this.reason || this.reverseId); }
    name(id:number):string {
        const p = this.details.players.find(player => player.id === id);
        return p ? p.firstName+' '+p.lastName : 'Player '+id;
    }
    resetPlayers():void { this.playerId = this.otherId = this.reverseId = 0; this.readPlayer(); }
    readPlayer():void {
        const slot = this.details.slots.find(s => s.playerId === this.playerId);
        this.preview = undefined;
        this.deduction = slot?.deduction ?? 0;
        this.subPlaying = !!slot?.subPlaying;
        this.substituteName = slot?.substituteName ?? '';
    }
    discard():void { this.reason = ''; this.resetPlayers(); }
    reverse(entry:AuditRow):void {
        this.reverseId = entry.id; this.preview = undefined;
        this.notice = 'Enter a reason and preview the reversal.';
    }
    description(entry:AuditRow):string {
        type Snapshot = {Slots:{PlayerId:number;Court:number;Seat:number;NextCourt:number;Deduction:number;SubPlaying:boolean;SubstituteName:string|null}[]};
        const before = JSON.parse(entry.beforeState) as Snapshot;
        const after = JSON.parse(entry.afterState) as Snapshot;
        const changed = after.Slots.flatMap(slot => {
            const previous = before.Slots.find(row=>row.PlayerId===slot.PlayerId);
            if (!previous) return [];
            const player = this.name(slot.PlayerId);
            if (previous.Court !== slot.Court || previous.Seat !== slot.Seat)
                return [player+' moved from Court '+previous.Court+' / '+previous.Seat+' to '+slot.Court+' / '+slot.Seat];
            if (previous.NextCourt !== slot.NextCourt)
                return [player+' next court '+previous.NextCourt+' → '+slot.NextCourt];
            if (previous.Deduction !== slot.Deduction)
                return [player+' deduction '+previous.Deduction+' → '+slot.Deduction];
            if (previous.SubPlaying !== slot.SubPlaying || previous.SubstituteName !== slot.SubstituteName)
                return [player+(slot.SubPlaying ? ' represented by '+(slot.SubstituteName || 'a substitute') : ' played in their own slot')];
            return [];
        });
        const type = {placement:'Swapped court positions', participation:'Corrected participation or deduction',
            movement:'Overrode next-court outcomes', standing:'Overrode weekly standing', 'restore-movement':'Restored calculated movement', 'restore-standing':'Restored calculated standings', reversal:'Reversed prior correction'}[entry.kind] ?? 'Week correction';
        return changed.length ? type+' · '+changed.join(' · ') : type;
    }
    private payload(confirmed:boolean) {
        return {version:this.details.week.version,kind:this.reverseId ? 'reverse' : this.kind, reason:this.reason,
            playerId:this.playerId,otherPlayerId:this.otherId,deduction:this.deduction,subPlaying:this.subPlaying,
            substituteName:this.substituteName,reverseId:this.reverseId,confirmed};
    }
    async loadHistory():Promise<void> {
        try { this.history = await firstValueFrom(this.api.reviewHistory<AuditHistory>(this.leagueId,this.path)); }
        catch (error) { this.fail(error); }
    }
    async review():Promise<void> {
        await this.run(async () => {
            this.reviewed = this.payload(false);
            this.preview = await firstValueFrom(this.api.post<ReviewPreview>(this.leagueId,this.path+'/review-preview',this.reviewed));
        });
    }
    async apply():Promise<void> {
        const reviewed = this.reviewed;
        if (!this.preview || !reviewed || this.busy) return;
        await this.run(async () => {
            if (!await this.confirm({title:'Apply reviewed correction?',message:this.preview?.regeneratedCourts.length ? 'This replaces the listed unscored matchups and confirms the revised attendance roster. Replace any printed score sheets.' : 'Only the selected week will be updated. Later saved weeks remain as recorded.',action:'Apply Correction'})) return;
            await firstValueFrom(this.api.put(this.leagueId,this.path+'/review',{...reviewed,confirmed:true,previewToken:this.preview?.previewToken}));
            this.discard();
            this.notice = 'Correction saved to this week and recorded in its history.';
            this.saved.emit();
            await this.loadHistory();
        });
    }
    private async run(action:()=>Promise<void>):Promise<void> {
        if (this.busy) return;
        this.busy = true; this.error = '';
        try { await action(); } catch (error) { this.fail(error); }
        finally { this.busy = false; }
    }
    private fail(error:unknown):void { this.error = (error as {error?:{message?:string}})?.error?.message ?? 'The week review could not be completed.'; }
}
