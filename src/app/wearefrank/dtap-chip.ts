import { Component, computed, input } from '@angular/core';

/** DTAP-omgevingschip: TEST teal, ACC violet, PRODUCTION zwart met gele stip, overig neutraal. */
@Component({
  selector: 'wf-dtap-chip',
  template:
    '<span class="dtap" [class]="\'dtap dtap--\' + kind()"><span class="dtap__dot" aria-hidden="true"></span>{{ stage() }}</span>',
  styles: [
    `
      :host {
        display: inline-flex;
      }
      .dtap {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 1px 7px;
        border-radius: 4px;
        background: var(--color-surface-subtle);
        color: var(--color-muted);
        font: 700 0.6875rem/18px var(--font-heading);
        letter-spacing: 0.02em;
        text-transform: uppercase;
      }
      .dtap__dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
      }
      .dtap--test {
        background: var(--color-dtap-test-tint);
        color: var(--color-dtap-test);
      }
      .dtap--acc {
        background: var(--color-dtap-acc-tint);
        color: var(--color-dtap-acc);
      }
      .dtap--prod {
        background: var(--color-black);
        color: #fff;
      }
      .dtap--prod .dtap__dot {
        background: var(--color-accent);
      }
    `,
  ],
})
export class DtapChip {
  readonly stage = input.required<string>();
  protected readonly kind = computed(() => {
    const stage = this.stage().toUpperCase();
    if (stage.startsWith('T')) return 'test';
    if (stage.startsWith('A')) return 'acc';
    if (stage.startsWith('P')) return 'prod';
    return 'other';
  });
}
