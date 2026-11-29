import { ChangeDetectionStrategy, Component, Input, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { injectConfirmation } from '../confirmation-dialog';
import { LadderApi, LadderRuleImpact, LadderRules } from './ladder-api';

@Component({
    selector: 'app-ladder-setup',
    imports: [FormsModule],
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./ladder.component.css', './ladder-setup.css'],
    template: `
    <section class="season-rules" aria-label="Ladder Rules">
      <h3>Ladder Rules</h3>
      @if (rules; as settings) {
        <form #form="ngForm" (ngSubmit)="review()">
          <div class="rule-groups" (change)="impact = undefined">
            <section>
              <h4>Court and Team Configuration</h4>
              <div class="rule-numbers">
                <label>Number of courts
                  <input name="courts" type="number" min="1" max="20" step="1" required [(ngModel)]="settings.courts" [disabled]="busy">
                </label>
                <label>Players per court
                  <select aria-label="Players per court" name="playersPerCourt" [ngModel]="settings.playersPerCourt" (ngModelChange)="setCourtSize($event)" [disabled]="busy">
                    <option [ngValue]="4">4 · Two versus two</option>
                    <option [ngValue]="6">6 · Three versus three</option>
                    <option [ngValue]="8">8 · Four versus four</option>
                  </select>
                </label>
              </div>
              <p>{{ settings.courts * settings.playersPerCourt }} positions · {{ settings.playersPerCourt / 2 }} players per team. Court 1 is highest.</p>
            </section>
            <section>
              <h4>Game Rotation</h4>
              <label>Games per court
                <select aria-label="Games per court" name="gamesPerCourt" [(ngModel)]="settings.gamesPerCourt" [disabled]="busy">
                  <option [ngValue]="maximumGames">Complete rotation · {{ maximumGames }} games</option>
                  @for (count of shorterRotations; track count) { <option [ngValue]="count">{{ count }}</option> }
                </select>
              </label>
              <p>{{ settings.courts * settings.gamesPerCourt }} games per league night. Shorter rotations balance teammate and opponent exposure without repeats.</p>
            </section>
            <section>
              <h4>Scoring Rules</h4>
              <div class="rule-numbers">
                <label>Rally scoring target <input name="target" type="number" min="1" max="99" step="1" required [(ngModel)]="settings.target" [disabled]="busy"></label>
                <label>Winning margin <input name="margin" type="number" min="1" max="9" step="1" required [(ngModel)]="settings.margin" [disabled]="busy"></label>
              </div>
              <label class="rule-toggle"><span>Allow nightly point deductions with a reason</span><input name="deductions" type="checkbox" [(ngModel)]="settings.allowDeductions" [disabled]="busy"></label>
            </section>
            <section>
              <h4>Movement Rules</h4>
              <label>Players moving each way per boundary
                <input name="exchanges" type="number" min="0" [max]="maximumExchange" step="1" required [(ngModel)]="settings.exchanges" [disabled]="busy">
              </label>
              <p>Movement between adjacent courts starts with adjusted Night Total. At a tied exchange boundary, compare season points through this week, then the previous finalized Night Total, then saved placement order.</p>
            </section>
            <section>
              <h4>Substitute Rules</h4>
              <label class="rule-toggle"><span>Keep substituted slots on their court</span><input name="subs" type="checkbox" [(ngModel)]="settings.restrictSubstitutes" [disabled]="busy"></label>
              <label class="rule-toggle"><span>Credit substitute points to season totals</span><input name="credit" type="checkbox" [(ngModel)]="settings.creditSubstitutePoints" [disabled]="busy"></label>
            </section>
          </div>
          @if (preparedWeek) {
            <label>Effective week
              <select aria-label="Effective week" name="applyPrepared" [(ngModel)]="applyPrepared" (ngModelChange)="impact = undefined" [disabled]="busy">
                <option [ngValue]="false">Next unprepared week</option>
                <option [ngValue]="true">Prepared Week {{ preparedWeek }} if unscored</option>
              </select>
            </label>
          }
          @if (form.invalid) { <p role="status">Enter valid court, scoring, and movement values. The current maximum exchange is {{ maximumExchange }}.</p> }
          <div class="rule-actions"><button type="submit" class="primary-action" [disabled]="busy || form.invalid">Review Rule Changes</button></div>
        </form>
        @if (impact; as change) {
          <section class="season-rules" aria-label="Rule change impact">
            <h4>Week {{ change.effectiveWeek }} rule changes</h4>
            <p>Current · {{ change.current.courts }} courts × {{ change.current.playersPerCourt }} players · {{ change.current.gamesPerCourt }} games per court</p>
            <p>Proposed · {{ change.proposed.courts }} courts × {{ change.proposed.playersPerCourt }} players · {{ change.capacity }} positions ·
              {{ change.proposed.gamesPerCourt }} games per court · {{ change.proposed.courts * change.proposed.gamesPerCourt }} total games</p>
            <dl>
              <div><dt>Points to win</dt><dd>{{ change.current.target }} → {{ change.proposed.target }}</dd></div>
              <div><dt>Winning margin</dt><dd>{{ change.current.margin }} → {{ change.proposed.margin }}</dd></div>
              <div><dt>Exchange each way</dt><dd>{{ change.current.exchanges }} → {{ change.proposed.exchanges }}</dd></div>
              <div><dt>Nightly deductions</dt><dd>{{ enabled(change.current.allowDeductions) }} → {{ enabled(change.proposed.allowDeductions) }}</dd></div>
              <div><dt>Substitute movement restriction</dt><dd>{{ enabled(change.current.restrictSubstitutes) }} → {{ enabled(change.proposed.restrictSubstitutes) }}</dd></div>
              <div><dt>Substitute season credit</dt><dd>{{ enabled(change.current.creditSubstitutePoints) }} → {{ enabled(change.proposed.creditSubstitutePoints) }}</dd></div>
            </dl>
            @if (change.capacityChange > 0) { <p>{{ change.capacityChange }} additional playing positions required.</p> }
            @if (change.capacityChange < 0) { <p>{{ -change.capacityChange }} fewer playing positions. Registrations and player history are preserved.</p> }
            @if (change.reassign) { <p>Review and save new court assignments before generating games.
              @if (change.slotsToReplace) { {{ change.slotsToReplace }} draft positions will be cleared. }</p> }
            @if (change.gamesToReplace) { <p>{{ change.gamesToReplace }} unscored matchups will be cleared for regeneration.</p> }
            @if (change.deductionsToClear) { <p>{{ change.deductionsToClear }} draft deductions will be cleared.</p> }
            <div class="rule-actions">
              <button type="button" class="primary-action" (click)="save()" [disabled]="busy">Save Ladder Rules</button>
              <button type="button" (click)="impact = undefined" [disabled]="busy">Cancel</button>
            </div>
          </section>
        }
      }
      @if (error) { <p role="alert">{{ error }}</p> }
      @if (saved) { <p role="status">Ladder rules saved.</p> }
    </section>`
})
export class LadderSetupComponent implements OnInit {
    @Input({required:true}) leagueId!: number;
    rules?: LadderRules;
    preparedWeek?: number | null;
    impact?: LadderRuleImpact;
    applyPrepared = false;
    busy = false;
    saved = false;
    error = '';
    private readonly confirm = injectConfirmation();

    constructor(private api: LadderApi) {}
    ngOnInit(): void {
        this.api.setup(this.leagueId).subscribe({
            next: setup => { this.rules = setup.rules; this.preparedWeek = setup.preparedWeek; },
            error: error => this.fail(error)
        });
    }
    get maximumGames(): number { return this.rules?.playersPerCourt === 4 ? 3 : this.rules?.playersPerCourt === 8 ? 35 : 10; }
    get maximumExchange(): number {
        const size = this.rules?.playersPerCourt ?? 6;
        return (this.rules?.courts ?? 0) > 2 ? size / 2 : size;
    }
    get shorterRotations(): number[] { return Array.from({length:this.maximumGames-1},(_,i)=>i+1); }
    enabled(value: boolean): string { return value ? 'Enabled' : 'Disabled'; }
    setCourtSize(size: number): void {
        if (!this.rules) return;
        this.rules.playersPerCourt = size;
        this.rules.gamesPerCourt = size === 8 ? 10 : this.maximumGames;
        this.impact = undefined;
    }
    async review(): Promise<void> {
        if (!this.rules || this.busy) return;
        this.busy = true; this.saved = false; this.error = ''; this.impact = undefined;
        try { this.impact = await firstValueFrom(this.api.previewSetup(this.leagueId,this.rules,this.applyPrepared)); }
        catch (error) { this.fail(error as {error?:{message?:string}}); }
        finally { this.busy = false; }
    }
    async save(): Promise<void> {
        const change = this.impact;
        if (!change || this.busy) return;
        this.busy = true; this.error = '';
        try {
            if ((change.gamesToReplace || change.slotsToReplace || change.deductionsToClear) &&
                !await this.confirm({title:'Apply rules to the prepared week?',
                    message:'The reviewed unscored matchups, draft assignments or deductions listed in the preview will be cleared.',
                    action:'Apply Rules',tone:'danger'})) return;
            await firstValueFrom(this.api.saveSetup(this.leagueId,change.proposed,this.applyPrepared,change.revision));
            this.rules = change.proposed;
            this.impact = undefined;
            this.saved = true;
        } catch (error) { this.fail(error as {error?:{message?:string}}); }
        finally { this.busy = false; }
    }
    private fail(error: {error?:{message?:string}}): void { this.error = error.error?.message || 'Ladder rules could not be loaded or saved.'; }
}
