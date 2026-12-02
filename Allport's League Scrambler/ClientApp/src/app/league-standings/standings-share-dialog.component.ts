import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnDestroy, inject, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { StandingsImageData, fitStandingsImage, measureStandingsImage, renderStandingsImage } from './standings-image';
import { ScheduleImageWeek, renderScheduleImage } from './schedule-image';

interface ScheduleShare {
    title: string;
    dialogTitle: string;
    schedule: ScheduleImageWeek[];
}

@Component({
    selector: 'app-standings-share-dialog',
    imports: [MatButtonModule, MatDialogModule],
    template: `
        <h2 mat-dialog-title>{{ dialogTitle }}</h2>
        <mat-dialog-content>
            <div class="preview-tools" role="group" aria-label="Preview size">
                <button mat-button type="button" [attr.aria-pressed]="!readableSize" (click)="setReadableSize(false)">{{ isSchedule ? 'Fit Entire Schedule' : 'Fit Entire Standings' }}</button>
                <button mat-button type="button" [attr.aria-pressed]="readableSize" (click)="setReadableSize(true)">Readable Size</button>
            </div>
            <div #preview class="preview" [class.readable-size]="readableSize" tabindex="0" role="region" [attr.aria-label]="isSchedule ? 'Schedule image preview' : 'Standings image preview'">
                @if (imageUrl) {
                    <img [src]="imageUrl" [style.--readable-width.px]="imageWidth" [alt]="imageDescription">
                } @else if (!message) {
                    <p role="status">{{ isSchedule ? 'Preparing schedule image…' : 'Preparing standings image…' }}</p>
                }
            </div>
            @if (message) { <p class="feedback" role="status">{{ message }}</p> }
        </mat-dialog-content>
        <mat-dialog-actions align="center">
            @if (blob) {
                <a mat-flat-button color="primary" [href]="imageUrl" [download]="filename">Download Image</a>
                <button mat-stroked-button type="button" [disabled]="copying" (click)="copyImage()">Copy Image</button>
            }
            <button mat-button mat-dialog-close type="button">Close</button>
        </mat-dialog-actions>
    `,
    styles: `
        :host { display: flex; flex-direction: column; height: 100%; }
        h2, .feedback { text-align: center; }
        h2 { padding-block: .4rem; }
        mat-dialog-content { display: flex; flex: 1; min-height: 0; max-height: none; flex-direction: column; padding: 0 .65rem; }
        .preview-tools { display: flex; flex-wrap: wrap; justify-content: center; margin-bottom: .35rem; }
        .preview-tools [aria-pressed="true"] { background: var(--hub-section, #e6eef8); }
        .preview { display: flex; flex: 1; min-height: 0; overflow: hidden; background: var(--hub-section, #eef3f9); border-radius: .4rem; }
        .preview p { margin: auto; }
        .preview img { display: block; width: 100%; height: 100%; object-fit: contain; }
        .preview.readable-size { overflow: auto; }
        .preview.readable-size img { flex: none; width: var(--readable-width); height: auto; margin: auto; }
        .feedback { margin: .25rem; }
        mat-dialog-actions { flex-wrap: wrap; gap: .35rem; padding: .4rem; }
    `
})
export class StandingsShareDialogComponent implements AfterViewInit, OnDestroy {
    private data = inject<StandingsImageData | ScheduleShare>(MAT_DIALOG_DATA);
    get dialogTitle(): string { return this.data.dialogTitle || 'Share Standings'; }
    get isSchedule(): boolean { return 'schedule' in this.data; }
    private readonly preview = viewChild.required<ElementRef<HTMLElement>>('preview');
    private readonly changeDetector = inject(ChangeDetectorRef);
    private observer?: ResizeObserver;
    private timer?: ReturnType<typeof setTimeout>;
    private metrics?: ReturnType<typeof measureStandingsImage>;
    private targetColumns = 0;
    private renderVersion = 0;
    private closed = false;
    blob?: Blob;
    imageUrl = '';
    imageWidth = 0;
    imageDescription = '';
    readableSize = false;
    copying = false;
    message = '';

    get filename(): string {
        return (this.data.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'standings') +
            (this.isSchedule ? '-schedule.png' : '.png');
    }

    ngAfterViewInit(): void {
        this.observer = new ResizeObserver(this.scheduleLayout);
        this.observer.observe(this.preview().nativeElement);
        window.addEventListener('resize', this.scheduleLayout);
        window.visualViewport?.addEventListener('resize', this.scheduleLayout);
        this.scheduleLayout();
    }

    setData(data: StandingsImageData): void {
        if (JSON.stringify(data) === JSON.stringify(this.data)) return;
        this.data = data;
        this.metrics = undefined;
        this.targetColumns = 0;
        this.renderVersion++;
        this.blob = undefined;
        this.message = '';
        this.scheduleLayout();
        this.changeDetector.markForCheck();
    }

    setReadableSize(readable: boolean): void {
        this.readableSize = readable;
        this.scheduleLayout();
    }

    private readonly scheduleLayout = (): void => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.updateLayout(), 100);
    };

    private async updateLayout(): Promise<void> {
        const frame = this.preview().nativeElement.getBoundingClientRect();
        if (!frame.width || !frame.height) return;
        let version = this.renderVersion;
        try {
            const data = this.data;
            if ('schedule' in data) {
                if (this.targetColumns) return;
                this.targetColumns = 1;
                version = ++this.renderVersion;
                const { blob, width } = await renderScheduleImage(data.title, data.schedule);
                if (this.closed || version !== this.renderVersion) return;
                this.clearImage();
                this.imageWidth = width;
                this.imageDescription = data.title + ', schedule grouped by Eastern start time';
                this.blob = blob;
                this.imageUrl = URL.createObjectURL(blob);
                return;
            }
            if (!data.rows.length) {
                this.clearImage();
                this.message = 'No standings are available for this selection.';
                return;
            }
            this.metrics ??= measureStandingsImage(data);
            const viewport = window.visualViewport;
            const layout = fitStandingsImage(this.metrics, Math.min(frame.width, viewport?.width ?? innerWidth),
                Math.min(frame.height, viewport?.height ?? innerHeight), this.readableSize);
            if (layout.columns === this.targetColumns) return;
            this.targetColumns = layout.columns;
            version = ++this.renderVersion;
            const blob = await renderStandingsImage(data, this.metrics, layout);
            if (this.closed || version !== this.renderVersion) return;
            this.clearImage();
            this.imageWidth = layout.width;
            this.imageDescription = data.title + ', ' + data.rows.length + ' ranked ' + (data.rankedItemLabel ?? 'players');
            this.blob = blob;
            this.imageUrl = URL.createObjectURL(blob);
        } catch {
            if (version === this.renderVersion) {
                this.targetColumns = 0;
                this.message = this.isSchedule ? 'The schedule image could not be prepared in this browser.' :
                    'The standings image could not be prepared in this browser.';
            }
        } finally {
            if (!this.closed && version === this.renderVersion) this.changeDetector.markForCheck();
        }
    }

    private clearImage(): void {
        if (this.imageUrl) URL.revokeObjectURL(this.imageUrl);
        this.imageUrl = '';
    }

    async copyImage(): Promise<void> {
        if (!this.blob || this.copying) return;
        this.copying = true;
        try {
            if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('Clipboard unavailable.');
            await navigator.clipboard.write([new ClipboardItem({'image/png': this.blob})]);
            this.message = this.isSchedule ? 'Schedule image copied.' : 'Standings image copied.';
        } catch {
            this.message = 'Could not copy the image. You can still download it.';
        } finally {
            this.copying = false;
            if (!this.closed) this.changeDetector.markForCheck();
        }
    }

    ngOnDestroy(): void {
        this.closed = true;
        this.observer?.disconnect();
        window.removeEventListener('resize', this.scheduleLayout);
        window.visualViewport?.removeEventListener('resize', this.scheduleLayout);
        clearTimeout(this.timer);
        this.clearImage();
    }
}
