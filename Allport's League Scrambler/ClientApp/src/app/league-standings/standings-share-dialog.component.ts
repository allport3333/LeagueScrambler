import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { StandingsImageData, renderStandingsImage } from './standings-image';

@Component({
    selector: 'app-standings-share-dialog',
    imports: [MatButtonModule, MatDialogModule],
    template: `
        <h2 mat-dialog-title>Share Standings</h2>
        <mat-dialog-content>
            @if (imageUrl) {
                <div class="preview-tools" role="group" aria-label="Preview size">
                    <button mat-button type="button" [attr.aria-pressed]="!actualSize" (click)="actualSize = false">Fit to Window</button>
                    <button mat-button type="button" [attr.aria-pressed]="actualSize" (click)="actualSize = true">Actual Size</button>
                </div>
                <div class="preview" [class.actual-size]="actualSize" tabindex="0" role="region" aria-label="Standings image preview">
                    <img [src]="imageUrl" [style.width.px]="imageWidth" [alt]="data.title + ', ' + data.rows.length + ' ranked players'">
                </div>
            } @else if (!message) {
                <p role="status">Preparing standings image…</p>
            }
            @if (message) { <p class="feedback" role="status">{{ message }}</p> }
        </mat-dialog-content>
        <mat-dialog-actions align="center">
            @if (imageUrl) {
                <a mat-flat-button color="primary" [href]="imageUrl" [download]="filename">Download Image</a>
                <button mat-stroked-button type="button" [disabled]="copying" (click)="copyImage()">Copy Image</button>
            }
            <button mat-button mat-dialog-close type="button">Close</button>
        </mat-dialog-actions>
    `,
    styles: `
        h2, .feedback { text-align: center; }
        mat-dialog-content { max-height: 70dvh; }
        .preview-tools { display: flex; flex-wrap: wrap; justify-content: center; margin-bottom: .5rem; }
        .preview-tools [aria-pressed="true"] { background: var(--hub-section, #e6eef8); }
        .preview { display: flex; overflow: auto; max-height: 56dvh; background: var(--hub-section, #eef3f9); border-radius: .4rem; }
        .preview img { display: block; margin: auto; max-width: 100%; max-height: 56dvh; object-fit: contain; height: auto; }
        .preview.actual-size img { flex: none; margin: 0; max-width: none; max-height: none; }
        mat-dialog-actions { flex-wrap: wrap; gap: .35rem; }
    `
})
export class StandingsShareDialogComponent implements OnInit, OnDestroy {
    readonly data = inject<StandingsImageData>(MAT_DIALOG_DATA);
    readonly filename = (this.data.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'standings') + '.png';
    imageUrl = '';
    imageWidth = 0;
    actualSize = false;
    copying = false;
    message = '';
    private blob?: Blob;
    private closed = false;
    private readonly changeDetector = inject(ChangeDetectorRef);

    async ngOnInit(): Promise<void> {
        try {
            const {blob, width} = await renderStandingsImage(this.data);
            if (this.closed) return;
            this.blob = blob;
            this.imageWidth = width;
            this.imageUrl = URL.createObjectURL(blob);
        } catch {
            this.message = 'The standings image could not be prepared in this browser.';
        } finally {
            if (!this.closed) this.changeDetector.markForCheck();
        }
    }

    async copyImage(): Promise<void> {
        if (!this.blob || this.copying) return;
        this.copying = true;
        try {
            if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('Clipboard unavailable.');
            await navigator.clipboard.write([new ClipboardItem({'image/png': this.blob})]);
            this.message = 'Standings image copied.';
        } catch {
            this.message = 'Could not copy the image. You can still download it.';
        } finally {
            this.copying = false;
            if (!this.closed) this.changeDetector.markForCheck();
        }
    }

    ngOnDestroy(): void {
        this.closed = true;
        if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
    }
}
