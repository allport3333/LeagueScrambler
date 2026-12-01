import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';

interface ReviewEvent {
    id: number;
    name: string;
    eventType: number;
    currentStatus: string;
    isActive: boolean;
    configuredDate: string | null;
    firstDate: string | null;
    lastDate: string | null;
    recordedDrawDates: string[];
    registrations: number;
    savedParticipants: number;
    fixtures: number;
    pairedFixtures: number;
    savedTeams: number;
    scores: number;
    unscoredTeams: number;
    guidedRounds: number;
    completedRounds: number;
    plannedRounds: number;
    proposedStatus: string | null;
    canVerifyKingQueen: boolean;
    canEstablishFinalPlacement: boolean;
    note: string | null;
    latest: {id: number; status: string; reason: string; changedBy: string; changedUtc: string; kingQueenFinal: boolean} | null;
}

@Component({
    imports: [FormsModule, MatButtonModule, RouterLink],
    styleUrl: './historical-seasons.component.css',
    styles: [`
        .review-grid { display: flex; justify-content: center; flex-wrap: wrap; gap: .75rem; }
        .review-card { flex: 0 1 23rem; min-width: 0; }
        .review-card h2, .review-form h2 { font-size: 1.15rem; }
        .review-card p { margin: .3rem 0; }
        details { margin: .45rem 0; }
        .review-form { max-width: 35rem; margin: .75rem auto; }
        label { display: block; margin: .5rem auto; }
        textarea { display: block; width: min(100%, 28rem); margin: .25rem auto; }
    `],
    template: `
      <main class="history">
        <header><a mat-button routerLink="/past-leagues">Past Leagues</a><h1>Historical Event Review</h1></header>
        @if (notice()) { <p role="status">{{ notice() }}</p> }
        @if (error()) { <p role="alert">{{ error() }}</p> }
        @if (loading()) { <p role="status">Loading event review&hellip;</p> }
        <div class="review-grid">
          @for (event of events(); track event.id) {
            <article class="archive-card review-card">
              <h2>{{ event.name }}</h2>
              <p>{{ event.eventType === 2 ? 'Tournament' : 'League' }} &middot; {{ event.currentStatus }}</p>
              @if (event.firstDate) { <p>{{ event.firstDate }} @if (event.lastDate !== event.firstDate) { to {{ event.lastDate }} }</p> }
              <p>{{ event.registrations }} registrations &middot; {{ event.savedParticipants }} saved draw participants</p>
              <p>{{ event.savedTeams }} saved teams &middot; {{ event.scores }} saved scores</p>
              @if (event.fixtures) { <p>{{ event.fixtures - event.pairedFixtures }} fixtures without paired scores</p> }
              @if (event.unscoredTeams) { <p>{{ event.unscoredTeams }} saved teams without scores</p> }
              @if (event.guidedRounds || event.plannedRounds) {
                <p>{{ event.completedRounds }} complete rounds &middot; {{ event.guidedRounds }} saved &middot; {{ event.plannedRounds }} planned</p>
              }
              <p>{{ event.note || ('Proposed status ' + event.proposedStatus) }}</p>
              @if (event.eventType === 2) { <p>{{ event.canEstablishFinalPlacement ? 'Final standings supported' : 'Final placement unverified' }}</p> }
              @if (event.configuredDate || event.recordedDrawDates.length || event.latest) {
                <details>
                  <summary>Review evidence</summary>
                  @if (event.configuredDate) { <p>Configured date {{ event.configuredDate }}</p> }
                  @if (event.recordedDrawDates.length) { <p>Saved draw dates {{ event.recordedDrawDates.join(', ') }}</p> }
                  @if (event.latest) { <p>Last review {{ event.latest.changedUtc.slice(0, 10) }} · {{ event.latest.reason }}</p> }
                </details>
              }
              @if (event.proposedStatus && (event.isActive || !event.latest || event.latest.status !== event.proposedStatus ||
                    (event.canVerifyKingQueen && !event.latest.kingQueenFinal))) {
                <button mat-stroked-button type="button" (click)="select(event)" [disabled]="saving()">Review Closure</button>
              }
        @if (selected()?.id === event.id) {
          <form class="review-form" (ngSubmit)="save(event)">
            <p>Close as <strong>{{ event.proposedStatus }}</strong>. Saved schedules, teams and scores stay available.</p>
            @if (event.canVerifyKingQueen) {
              <label><input type="checkbox" name="kingQueenFinal" [(ngModel)]="kingQueenFinal" [disabled]="saving()">
                Confirm the saved K/Q standings are final for this season</label>
            }
            <label>Review evidence
              <textarea name="reason" [(ngModel)]="reason" required maxlength="500" rows="3" [disabled]="saving()"></textarea>
            </label>
            <button mat-stroked-button type="button" (click)="selected.set(null)" [disabled]="saving()">Cancel</button>
            <button mat-raised-button color="primary" type="submit" [disabled]="saving() || !reason.trim()">Close Event</button>
          </form>
        }
            </article>
          }
        </div>
      </main>
    `
})
export class HistoricalEventReviewComponent {
    private readonly http = inject(HttpClient);
    readonly events = signal<ReviewEvent[]>([]);
    readonly selected = signal<ReviewEvent | null>(null);
    readonly loading = signal(false);
    readonly saving = signal(false);
    readonly notice = signal('');
    readonly error = signal('');
    reason = '';
    kingQueenFinal = false;

    constructor() { this.load(); }

    private load() {
        this.loading.set(true);
        this.http.get<ReviewEvent[]>('/api/historical-event-review').subscribe({
            next: events => { this.events.set(events); this.loading.set(false); },
            error: () => { this.loading.set(false); this.error.set('Could not load the historical event review.'); }
        });
    }

    select(event: ReviewEvent) {
        this.reason = '';
        this.kingQueenFinal = event.latest?.kingQueenFinal ?? false;
        this.error.set('');
        this.notice.set('');
        this.selected.set(event);
    }

    save(event: ReviewEvent) {
        if (this.saving() || !this.reason.trim() || !window.confirm('Close ' + event.name + ' as ' + event.proposedStatus + '?')) return;
        this.saving.set(true);
        this.error.set('');
        this.http.post('/api/historical-event-review/' + event.id, {
            status: event.proposedStatus, expectedRevision: event.latest?.id ?? null,
            kingQueenFinal: this.kingQueenFinal, reason: this.reason.trim()
        }).subscribe({
            next: () => { this.selected.set(null); this.saving.set(false); this.notice.set('Closure recorded.'); this.load(); },
            error: problem => { this.saving.set(false); this.error.set(problem.error?.message ?? 'Could not close this event.'); }
        });
    }
}
