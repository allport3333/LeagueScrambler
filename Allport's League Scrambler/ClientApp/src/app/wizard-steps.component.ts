import { Component, input, output } from '@angular/core';

export interface WizardStep { title: string; complete: boolean; available: boolean; optional?: boolean; }

@Component({
    selector: 'app-wizard-steps',
    template: `
      <nav [attr.aria-label]="label()">
        <ol>
          @for (item of steps(); track item.title; let index = $index) {
            <li><button type="button" [attr.aria-current]="active() === index + 1 ? 'step' : null"
              [disabled]="busy() || !item.available" (click)="selectStep.emit(index + 1)">
              <span class="number" aria-hidden="true">{{ index + 1 }}</span>
              <span>{{ item.title }}<small>{{ item.complete ? 'Completed' : item.optional ? 'Optional' : '' }}</small></span>
              @if (item.complete) { <span aria-hidden="true">✓</span> }
            </button></li>
          }
        </ol>
        <label>Step {{ active() }} of {{ steps().length }}
          <select [attr.aria-label]="label()" [value]="active()" [disabled]="busy()"
              (change)="choose($event)">
            @for (item of steps(); track item.title; let index = $index) {
              <option [value]="index + 1" [selected]="active() === index + 1" [disabled]="!item.available">{{ index + 1 }}. {{ item.title }}{{ item.complete ? ' ✓' : '' }}</option>
            }
          </select>
        </label>
      </nav>
    `,
    styles: [`
      :host { display:block; min-width:0; }
      ol { list-style:none; padding:0; margin:0; display:grid; gap:.28rem; }
      button { width:100%; display:grid; grid-template-columns:1.65rem 1fr auto; gap:.5rem; align-items:center;
        text-align:start; padding:.48rem; color:inherit; background:transparent; border:1px solid transparent; border-radius:.4rem; }
      button:enabled { cursor:pointer; }
      button:disabled { opacity:.63; }
      button[aria-current=step] { border-color:var(--hub-link,#315e8a); background:var(--hub-section,#e8eff7); font-weight:700; }
      :is(button,select):focus-visible { outline:2px solid var(--hub-link,#315e8a); outline-offset:2px; }
      small { display:block; line-height:1.15; color:var(--hub-muted,#4b6177); }
      .number { display:grid; place-items:center; width:1.6rem; height:1.6rem; border:1px solid var(--hub-border,#a0b0c1); border-radius:50%; }
      label { display:none; }
      @media(max-width: 790px) {
        ol { display:none; }
        label { display:grid; gap:.25rem; font-weight:650; }
        select { width:100%; padding:.42rem; color:inherit; background:var(--hub-surface,Canvas); border:1px solid var(--hub-border,#a0b0c1); border-radius:.4rem; }
      }
    `]
})
export class WizardStepsComponent {
    readonly label = input.required<string>();
    readonly steps = input.required<WizardStep[]>();
    readonly active = input.required<number>();
    readonly busy = input(false);
    readonly selectStep = output<number>();

    choose(event: Event): void {
        const select = event.target as HTMLSelectElement;
        const requested = Number(select.value);
        select.value = String(this.active());
        this.selectStep.emit(requested);
    }
}
