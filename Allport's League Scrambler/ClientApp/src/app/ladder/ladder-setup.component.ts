import { ChangeDetectionStrategy, Component, Input, OnInit, ViewChild } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { LadderApi, LadderRules } from './ladder-api';

@Component({
    selector: 'app-ladder-setup',
    imports: [FormsModule, RouterLink],
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './ladder.component.css',
    template: `
    <section class="ladder-panel" aria-label="Ladder season rules">
      <h3>Ladder Season Rules</h3>
      <p>Six players per court, teams of three, and ten unique games. Court 1 is the highest court.</p>
      @if (rules) {
        @if (locked) { <p>Season rules were saved with the first week.</p> }
        <form (ngSubmit)="save()" #form="ngForm">
          <fieldset [disabled]="locked || busy" class="ladder-fields">
            <label>Number of courts <input name="courts" type="number" min="1" max="20" required [(ngModel)]="rules.courts"></label>
            <label>Rally scoring target <input name="target" type="number" min="1" max="99" required [(ngModel)]="rules.target"></label>
            <label>Winning margin <input name="margin" type="number" min="1" max="9" required [(ngModel)]="rules.margin"></label>
            <label>Players moving each way per boundary <input name="exchanges" type="number" min="0" max="3" required [(ngModel)]="rules.exchanges"></label>
            <label class="check"><input name="subs" type="checkbox" [(ngModel)]="rules.restrictSubstitutes"> Keep substituted slots on their court</label>
            <label class="check"><input name="attendance" type="checkbox" [(ngModel)]="rules.requireAttendance"> Require sign-in or a substitute before generating games</label>
            <label class="check"><input name="deductions" type="checkbox" [(ngModel)]="rules.allowDeductions"> Allow nightly point deductions with a reason</label>
            <label class="check"><input name="credit" type="checkbox" [(ngModel)]="rules.creditSubstitutePoints"> Credit substitute points to season totals</label>
          </fieldset>
          <p>{{ rules.courts * 6 }} players fill these courts. Movement ties are resolved by an organizer.</p>
          @if (!locked && !guided) { <button type="submit" [disabled]="busy || form.invalid">Save Ladder Rules</button> }
        </form>
        @if (!guided) { <a [routerLink]="['/ladder',leagueId]">Open Ladder Management</a> }
      }
      @if (error) { <p role="alert">{{ error }}</p> }
      @if (saved) { <p role="status">Ladder rules saved.</p> }
    </section>`
})
export class LadderSetupComponent implements OnInit {
    @Input({required:true}) leagueId!: number;
    @Input() guided = false;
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
