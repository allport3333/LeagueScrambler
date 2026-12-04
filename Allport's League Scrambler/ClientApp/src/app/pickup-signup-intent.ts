const key = 'pickup-signup-intent';

export function setPickupSignupIntent(destination: string, waitlist: boolean | null): void {
    try {
        if (waitlist === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, destination + (waitlist ? '?waitlist=true' : ''));
    } catch { /* Sign-in and manual signup remain available without browser storage. */ }
}

export function pickupSignupIntent(destination: string): boolean | null {
    try {
        const saved = sessionStorage.getItem(key);
        if (saved === destination) return false;
        if (saved === destination + '?waitlist=true') return true;
    } catch { /* An unavailable intent never triggers a signup. */ }
    return null;
}
