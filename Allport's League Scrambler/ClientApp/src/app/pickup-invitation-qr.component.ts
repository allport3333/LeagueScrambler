import { Component, computed, input } from '@angular/core';
import qrcode from 'qrcode-generator';
import { formatCalendarDate } from './league-time';

export function pickupInvitationUrl(sessionId: string): string {
    return new URL('/pickup/' + sessionId, window.location.origin).href;
}

@Component({
    selector: 'app-pickup-invitation-qr',
    template: `
      <h3>Scan to join this game</h3>
      <p>{{ name() }} &middot; {{ date() }}</p>
      <img [src]="code()" alt="Scan to open this Pickup game">
    `,
    styles: `
      :host { display: block; min-width: 0; text-align: center; margin: .75rem auto; }
      h3 { font-size: 1.15rem; margin: 0 0 .25rem; }
      p { margin: 0 0 .5rem; }
      img {
        display: block;
        width: min(100%, var(--pickup-qr-size, 22rem));
        aspect-ratio: 1;
        height: auto;
        margin-inline: auto;
        background: white;
        image-rendering: pixelated;
      }
    `
})
export class PickupInvitationQrComponent {
    readonly sessionId = input.required<string>();
    readonly name = input.required<string>();
    readonly localDate = input.required<string>();
    readonly date = computed(() => formatCalendarDate(this.localDate()));
    readonly code = computed(() => {
        const code = qrcode(0, 'M');
        code.addData(pickupInvitationUrl(this.sessionId()));
        code.make();
        return code.createDataURL(8, 32);
    });
}
