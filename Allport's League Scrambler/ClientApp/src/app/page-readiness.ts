import { HttpContext, HttpContextToken, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, NgZone, inject, signal } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';
import { finalize, tap, timeout } from 'rxjs';

const backgroundRequest = new HttpContextToken(() => false);
export const backgroundPageRequest = () => new HttpContext().set(backgroundRequest, true);

type Phase = 'loading' | 'ready' | 'error';
interface Load {
    navigationId: number | null;
    pending: number;
    failure: boolean;
    ended: boolean;
    frame?: number;
    deadline?: ReturnType<typeof setTimeout>;
}

@Injectable({ providedIn: 'root' })
export class PageReadiness {
    private readonly zone = inject(NgZone);
    private readonly status = signal<Phase>('loading');
    readonly phase = this.status.asReadonly();
    private current: Load | undefined;
    private previous: Load | undefined;
    private previousPhase: Phase = 'ready';
    private started = false;

    constructor() {
        inject(Router).events.subscribe(event => {
            if (event instanceof NavigationStart) {
                if (!this.started && this.current) {
                    this.started = true;
                    this.current.navigationId = event.id;
                    return;
                }
                if (!this.current || this.current.ended || this.current.navigationId === null) {
                    this.previous = this.current;
                    this.previousPhase = this.status();
                } else {
                    this.clear(this.current);
                }
                this.begin(event.id);
            } else if (event instanceof NavigationEnd && this.current?.navigationId === event.id) {
                if (this.previous) this.clear(this.previous);
                this.previous = undefined;
                this.current.ended = true;
                this.check(this.current);
            } else if (event instanceof NavigationCancel && this.current?.navigationId === event.id) {
                this.clear(this.current);
                this.current = this.previous;
                this.status.set(this.current ? 'loading' : (this.previousPhase === 'loading' ? 'ready' : this.previousPhase));
                if (this.current) this.check(this.current);
            } else if (event instanceof NavigationError && this.current?.navigationId === event.id) {
                this.finish(this.current, 'error');
            }
        });
        this.begin(null, false);
    }

    /** Use for a whole-view refresh after the page's existing edit guard has approved it. */
    async rebuild(work: () => Promise<void>): Promise<void> {
        const ownsLoad = !this.current;
        const load = this.current ?? this.begin(null);
        const release = this.hold();
        try { await work(); }
        catch (error) { load.failure = true; throw error; }
        finally {
            if (ownsLoad) load.ended = true;
            release?.();
        }
    }

    /** For required initialization that spans non-HTTP work or async boundaries. */
    hold(): (() => void) | undefined {
        const load = this.current;
        if (!load) return;
        load.pending++;
        let released = false;
        return () => {
            if (released) return;
            released = true;
            load.pending--;
            this.check(load);
        };
    }

    trackRequest() {
        const load = this.current;
        const done = this.hold();
        if (!load || !done) return;
        return {
            done,
            fail: () => {
                load.failure = true;
                this.check(load);
            }
        };
    }

    retry(): void { location.reload(); }

    private begin(navigationId: number | null, ended = true): Load {
        const load: Load = {navigationId, pending: 0, failure: false, ended: navigationId === null && ended};
        this.current = load;
        this.status.set('loading');
        this.zone.runOutsideAngular(() => {
            load.deadline = setTimeout(() => this.zone.run(() => this.finish(load, 'error')), 45000);
        });
        return load;
    }

    private check(load: Load): void {
        if (load !== this.current || !load.ended || load.frame !== undefined || (load.pending && !load.failure)) return;
        // Allow promise continuations, Angular rendering, and child component initialization
        // to register dependent work before the next paint.
        this.zone.runOutsideAngular(() => {
            load.frame = requestAnimationFrame(() => this.zone.run(() => {
                load.frame = undefined;
                if (load !== this.current || !load.ended) return;
                if (load.failure) this.finish(load, 'error');
                else if (!load.pending) this.finish(load, 'ready');
            }));
        });
    }

    private clear(load: Load): void {
        clearTimeout(load.deadline);
        if (load.frame !== undefined) cancelAnimationFrame(load.frame);
    }

    private finish(load: Load, phase: Phase): void {
        this.clear(load);
        if (this.current !== load) return;
        if (this.previous) this.clear(this.previous);
        this.previous = undefined;
        this.current = undefined;
        this.status.set(phase);
    }
}

export const pageReadinessInterceptor: HttpInterceptorFn = (request, next) => {
    const url = new URL(request.url, document.baseURI);
    if (url.origin !== location.origin || !url.pathname.toLowerCase().startsWith('/api/') ||
        request.context.get(backgroundRequest)) return next(request);

    const tracking = inject(PageReadiness).trackRequest();
    if (!tracking) return next(request);
    return next(request).pipe(
        timeout({each: 35000}),
        tap({error: (error: unknown) => {
            // Forbidden, missing and validation responses have existing route-specific
            // interpretations, such as an unlinked account or unavailable saved session.
            if (!(error instanceof HttpErrorResponse) || error.status === 0 || error.status >= 500)
                tracking.fail();
        }}),
        finalize(tracking.done)
    );
};
