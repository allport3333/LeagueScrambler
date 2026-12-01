import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

interface ReviewEvent {
    id: number;
    leagueName: string;
    eventTypeId: number;
    latest: {id: number; activityType: number; reason: string; changedBy: string; changedUtc: string} | null;
    fixtures: number;
    hasTournamentSetup: boolean;
}

@Component({
    imports: [FormsModule, MatButtonModule, RouterLink],
    styleUrl: './historical-seasons.component.css',
    styles: [`
        header, .review-form { max-width: 38rem; margin-inline: auto; }
        .review-form { display: grid; gap: .7rem; justify-items: center; }
        .review-form label { display: grid; text-align: start; gap: .25rem; width: min(100%, 28rem); }
        select, textarea { width: 100%; }
        .review-form select { min-height: 42px; }
    `],
    template: `
        <main class="history">
          <header>
            <a mat-button routerLink="/past-leagues">Past Leagues</a>
            <h1>Review Legacy Event Types</h1>
            <p>Set the activity type shown in player history.</p>
          </header>
          <p role="status">{{ notice() }}</p>
          @if (error()) { <p role="alert">{{ error() }}</p> }
          @if (events().length) {
            <form class="archive-card review-form" (ngSubmit)="save()" #form="ngForm">
              <label>Event
                <select name="event" [ngModel]="selectedId" (ngModelChange)="select($event)" [disabled]="saving()">
                  <option [ngValue]="null">Choose an event</option>
                  @for (event of events(); track event.id) { <option [ngValue]="event.id">{{ event.leagueName }}</option> }
                </select>
              </label>
              @if (selected(); as event) {
                <p>Operational records use {{ types[event.eventTypeId] }} storage. This event has
                  {{ event.fixtures }} league fixtures and {{ event.hasTournamentSetup ? 'a tournament setup' : 'no tournament setup' }}.
                  The history label leaves these records and workflows intact.</p>
                @if (event.latest) {
                  <p>Last correction {{ event.latest.changedUtc.slice(0, 10) }} &middot; {{ event.latest.reason }}</p>
                }
                <label>Historical activity type
                  <select name="type" [(ngModel)]="activityType" [disabled]="saving()">
                    <option [ngValue]="1">League</option><option [ngValue]="2">Tournament</option><option [ngValue]="3">Pickup</option>
                  </select>
                </label>
                <label>Evidence for the correction
                  <textarea name="reason" [(ngModel)]="reason" required maxlength="400" rows="3" [disabled]="saving()"></textarea>
                </label>
                <button mat-raised-button color="primary" type="submit"
                    [disabled]="saving() || form.invalid || !reason.trim() || activityType === (event.latest?.activityType ?? event.eventTypeId)">
                  {{ saving() ? 'Saving…' : 'Save Classification' }}
                </button>
              }
            </form>
          }
        </main>
    `
})
export class ActivityClassificationComponent {
    private readonly http = inject(HttpClient);
    readonly types = {1: 'League', 2: 'Tournament', 3: 'Pickup'};
    readonly events = signal<ReviewEvent[]>([]);
    readonly selected = signal<ReviewEvent | null>(null);
    readonly saving = signal(false);
    readonly error = signal('');
    readonly notice = signal('');
    selectedId: number | null = null;
    activityType = 1;
    reason = '';

    constructor() { this.load(); }

    private load() {
        this.http.get<ReviewEvent[]>('/api/player-activity/classifications').subscribe({
            next: events => { this.events.set(events); this.select(this.selectedId); },
            error: () => this.error.set('Legacy event classifications are unavailable.')
        });
    }

    select(id: number | null) {
        this.selectedId = id;
        const event = this.events().find(row => row.id === id) ?? null;
        this.selected.set(event);
        this.activityType = event?.latest?.activityType ?? event?.eventTypeId ?? 1;
        this.reason = '';
    }

    save() {
        const event = this.selected();
        if (!event || !this.reason.trim() || this.saving()) return;
        this.saving.set(true);
        this.error.set('');
        this.notice.set('');
        this.http.post('/api/player-activity/classifications/' + event.id, {
            activityType: this.activityType, expectedRevision: event.latest?.id ?? null, reason: this.reason.trim()
        }).subscribe({
            next: () => { this.saving.set(false); this.notice.set('Classification saved.'); this.load(); },
            error: problem => {
                this.saving.set(false);
                this.error.set(problem.status === 409 ? 'This event was updated by another organizer. Reopen the review before saving.'
                    : 'The classification could not be saved. Your edits are still available.');
            }
        });
    }
}
