import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom, timeout } from 'rxjs';

interface Candidate {
    id: number;
    firstName: string;
    lastName: string;
    gender: string | null;
    displayName?: string;
    exact: boolean;
    member: boolean;
    registered: boolean;
    playing: boolean;
}

interface RequestReview {
    submittedName: string;
    sessionName: string;
    localDate: string;
    recurring: boolean;
    state: number;
    matchable: boolean;
    canApprove: boolean;
    candidates: Candidate[];
}

export interface PickupReviewResult { message?: string; refresh: boolean; }

export const pickupRequestReviewOptions = {
    width: '40rem', maxWidth: 'calc(100vw - 1rem)', maxHeight: 'calc(100dvh - 1rem)', autoFocus: 'dialog'
};

@Component({
    selector: 'app-pickup-request-review',
    imports: [DatePipe, FormsModule, MatButtonModule, MatDialogModule],
    templateUrl: './pickup-request-review.component.html',
    styleUrl: './pickup-request-review.component.css',
    changeDetection: ChangeDetectionStrategy.Eager
})
export class PickupRequestReviewComponent {
    private readonly http = inject(HttpClient);
    private readonly destroy = inject(DestroyRef);
    private readonly dialog = inject<MatDialogRef<PickupRequestReviewComponent, PickupReviewResult>>(MatDialogRef);
    private readonly data = inject<{sessionId: string; requestId: string}>(MAT_DIALOG_DATA);
    private readonly endpoint = '/api/pickup/sessions/' + this.data.sessionId + '/registrations/' + this.data.requestId;
    review?: RequestReview;
    query = '';
    selected?: number;
    loading = false;
    saving = false;
    loadError = '';
    error = '';
    creating = false;
    profile = {firstName: '', lastName: '', gender: ''};
    profileMatches: Pick<Candidate, 'id' | 'firstName' | 'lastName' | 'gender'>[] = [];
    separateProfile = false;

    ngOnInit(): void { void this.search(); }

    async search(query?: string): Promise<void> {
        if (this.loading || this.saving) return;
        this.loading = true;
        this.loadError = '';
        this.error = '';
        this.selected = undefined;
        try {
            this.review = await firstValueFrom(this.http.get<RequestReview>(this.endpoint + '/review', {
                params: query === undefined ? {} : {q: query.trim()}
            }).pipe(timeout(15000), takeUntilDestroyed(this.destroy)));
            if (query === undefined) this.query = this.review.submittedName;
        } catch (error) {
            this.loadError = this.message(error, 'Could not load the request. Try again.');
        } finally {
            this.loading = false;
        }
    }

    get pending(): boolean { return this.review?.state === 1; }
    get status(): string {
        return this.review?.state === 2 ? 'Approved' : this.review?.state === 4 ? 'Declined' : 'No longer pending';
    }
    get profileValid(): boolean {
        return !!(this.profile.firstName.trim() && this.profile.lastName.trim() && this.profile.gender &&
            (!this.profileMatches.length || this.separateProfile));
    }

    beginProfile(): void {
        const words = this.review.submittedName.trim().split(/\s+/);
        this.profile = {firstName: words.length > 1 ? words.slice(0, -1).join(' ') : words[0],
            lastName: words.length > 1 ? words.at(-1) : '', gender: ''};
        this.clearProfileMatches();
        this.creating = true;
        this.error = '';
    }

    clearProfileMatches(): void {
        this.profileMatches = [];
        this.separateProfile = false;
    }

    backToMatches(searchName?: string): void {
        this.creating = false;
        this.error = '';
        if (searchName) {
            this.query = searchName;
            void this.search(searchName);
        }
    }

    approveSelected(): void {
        if (this.selected !== undefined) void this.resolve({approve: true, playerId: this.selected});
    }

    approveNew(): void {
        if (this.profileValid) void this.resolve({approve: true, profile: {...this.profile,
            reviewedMatches: this.profileMatches.map(player => player.id)}});
    }

    async resolve(body: {approve: boolean; playerId?: number; profile?: object}): Promise<void> {
        if (!this.pending || this.loading || this.saving || body.approve && !this.review.canApprove) return;
        this.saving = this.dialog.disableClose = true;
        this.error = '';
        try {
            const result = await firstValueFrom(this.http.post<{message?: string}>(this.endpoint, body)
                .pipe(timeout(20000), takeUntilDestroyed(this.destroy)));
            this.dialog.close({refresh: true, message: result?.message || (body.approve ? 'Request approved.' : 'Request declined.')});
        } catch (error) {
            if (Array.isArray(error.error?.matches)) {
                this.profileMatches = error.error.matches;
                this.separateProfile = false;
            }
            if (typeof error.error?.state === 'number') {
                this.review = {...this.review, state: error.error.state};
                this.creating = false;
            }
            this.error = this.message(error, 'Could not resolve the request. Try again.');
        } finally {
            this.saving = this.dialog.disableClose = false;
        }
    }

    close(): void { this.dialog.close({refresh: !!this.review && !this.pending}); }

    private message(error: any, fallback: string): string { return error.status < 500 && error.error?.message || fallback; }
}
