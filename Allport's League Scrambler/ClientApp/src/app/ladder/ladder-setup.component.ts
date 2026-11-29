import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { LadderApi, LadderCalendar, LadderRules } from './ladder-api';

@Component({
    selector: 'app-ladder-setup',
    imports: [DatePipe, FormsModule, RouterLink],
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./ladder.component.css', './ladder-setup.css'],
    template: `
    <section class="season-rules" aria-label="Ladder season rules">
      <h3>Ladder Season Rules</h3>
      @if (rules; as current) {
        @if (locked) { <p class="rule-notice">These rules are locked to protect existing competition results.</p> }
        <form (ngSubmit)="save()" #form="ngForm">
          <div class="rule-groups">
            <section>
              <h4>Court Configuration</h4>
              @if (locked) { <dl><div><dt>Courts</dt><dd>{{ current.courts }}</dd></div></dl> }
              @else {
                <label>Number of courts
                  <input name="courts" type="number" min="1" max="20" step="1" required [(ngModel)]="current.courts" #courts="ngModel" [disabled]="busy">
                </label>
                @if (courts.invalid && courts.touched) { <small role="alert">Enter 1–20 courts.</small> }
              }
              <p>{{ current.courts * 6 }} positions · Six players per court · Three per team</p>
              <p>Ten unique games per court. Court 1 is the highest court.</p>
            </section>
            <section>
              <h4>Scoring and Movement</h4>
              @if (locked) {
                <dl>
                  <div><dt>Points to win</dt><dd>{{ current.target }}</dd></div>
                  <div><dt>Winning margin</dt><dd>{{ current.margin }}</dd></div>
                  <div><dt>Movement each way per boundary</dt><dd>{{ current.exchanges }}</dd></div>
                  <div><dt>Nightly deductions</dt><dd>{{ current.allowDeductions ? 'Enabled' : 'Disabled' }}</dd></div>
                </dl>
              } @else {
                <div class="rule-numbers">
                  <label>Rally scoring target
                    <input name="target" type="number" min="1" max="99" step="1" required [(ngModel)]="current.target" #target="ngModel" [disabled]="busy">
                    @if (target.invalid && target.touched) { <small role="alert">Enter 1–99 points.</small> }
                  </label>
                  <label>Winning margin
                    <input name="margin" type="number" min="1" max="9" step="1" required [(ngModel)]="current.margin" #margin="ngModel" [disabled]="busy">
                    @if (margin.invalid && margin.touched) { <small role="alert">Enter 1–9 points.</small> }
                  </label>
                  <label>Players moving each way per boundary
                    <input name="exchanges" type="number" min="0" max="3" step="1" required [(ngModel)]="current.exchanges" #exchanges="ngModel" [disabled]="busy">
                    @if (exchanges.invalid && exchanges.touched) { <small role="alert">Enter 0–3 players.</small> }
                  </label>
                </div>
                <label class="rule-toggle"><span>Allow nightly point deductions with a reason</span><input name="deductions" type="checkbox" [(ngModel)]="current.allowDeductions" [disabled]="busy"></label>
              }
              <p>Adjusted Night Total determines movement. A tie at a movement boundary uses season points through that week, then the previous finalized Night Total, then saved court placement order.</p>
            </section>
            <section>
              <h4>Substitute Rules</h4>
              @if (locked) {
                <dl>
                  <div><dt>Keep substituted slots on their court</dt><dd>{{ current.restrictSubstitutes ? 'Enabled' : 'Disabled' }}</dd></div>
                  <div><dt>Credit substitute points to season totals</dt><dd>{{ current.creditSubstitutePoints ? 'Enabled' : 'Disabled' }}</dd></div>
                </dl>
              } @else {
                <label class="rule-toggle"><span>Keep substituted slots on their court</span><input name="subs" type="checkbox" [(ngModel)]="current.restrictSubstitutes" [disabled]="busy"></label>
                <label class="rule-toggle"><span>Credit substitute points to season totals</span><input name="credit" type="checkbox" [(ngModel)]="current.creditSubstitutePoints" [disabled]="busy"></label>
              }
            </section>
          </div>
          @if (!guided) {
            <div class="rule-actions">
              @if (!locked) { <button type="submit" class="primary-action" [disabled]="busy || form.invalid">Save Ladder Rules</button> }
              <a [routerLink]="['/ladder',leagueId]">Open Ladder Management</a>
            </div>
          }
        </form>
      }
      @if (error) { <p role="alert">{{ error }}</p> }
      @if (saved) { <p role="status">Ladder rules saved.</p> }
    </section>
    @if (!guided) {
      <section class="season-rules season-schedule" aria-label="Season schedule">
        <div>
          <h3>Season Schedule</h3>
          @if (scheduledNights.length) {
            <p>{{ scheduledNights.length }} league nights
              @if (nextNight; as next) { · Next {{ next.date + 'T12:00:00Z' | date:'mediumDate':'UTC' }} }
              · Last scheduled {{ scheduledNights.at(-1)?.date + 'T12:00:00Z' | date:'mediumDate':'UTC' }}
            </p>
          } @else { <p>No league nights are on the calendar.</p> }
        </div>
        <button type="button" (click)="manageSchedule.emit()">Manage Ladder Schedule</button>
      </section>
    }`
})
export class LadderSetupComponent implements OnInit {
    @Input({required:true}) leagueId!: number;
    @Input() guided = false;
    @Output() manageSchedule = new EventEmitter<void>();
    calendar?: LadderCalendar;
    get scheduledNights() {
        return this.calendar?.entries.filter(entry => !['Canceled','Skipped'].includes(entry.status)) ?? [];
    }
    get nextNight() {
        return this.scheduledNights.find(entry => entry.date >= this.calendar!.today && entry.status !== 'Finalized');
    }
    @ViewChild(NgForm) form?: NgForm;
    rules?: LadderRules;
    private savedRules = '';
    get dirty(): boolean { return !!this.rules && JSON.stringify(this.rules) !== this.savedRules; }
    busy = false;
    locked = false;
    saved = false;
    error = '';
    constructor(private api: LadderApi) {}
    ngOnInit(): void {
        if (!this.guided) this.api.calendar(this.leagueId).subscribe({next: calendar => this.calendar = calendar, error: () => {}});
        this.api.setup(this.leagueId).subscribe({
            next: setup => {
                this.rules = setup.rules; this.locked = setup.locked;
                this.savedRules = JSON.stringify(setup.rules);
            },
            error: error => this.fail(error)
        });
    }
    async save(): Promise<boolean> {
        if (this.locked) return true;
        if (this.busy || !this.rules || this.form?.invalid) return false;
        this.busy = true; this.saved = false; this.error = '';
        try {
            await firstValueFrom(this.api.saveSetup(this.leagueId,this.rules));
            this.savedRules = JSON.stringify(this.rules);
            this.saved = true;
            return true;
        } catch (error) {
            this.fail(error as {error?:{message?:string}});
            return false;
        } finally { this.busy = false; }
    }
    private fail(error: {error?:{message?:string}}): void { this.error = error.error?.message || 'Ladder rules could not be loaded or saved.'; }
}
