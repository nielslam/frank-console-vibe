import { Component, computed, input } from '@angular/core';
import { FfEnvChip, FfTag } from '@frankframework/ui-angular';
import type { Environment } from '@frankframework/ui-angular';

/**
 * DTAP-omgevingschip op `ff-env-chip` (DEV slate, TEST teal, ACC violet, PROD zwart met gele stip).
 * Een stage buiten D/T/A/P (zoals LOC) kent de library niet: die tonen we als neutrale tag met de
 * eigen naam, zodat de informatie niet verloren gaat.
 */
@Component({
  selector: 'wf-dtap-chip',
  imports: [FfEnvChip, FfTag],
  template: `
    @if (environment(); as env) {
      <ff-env-chip [environment]="env" />
    } @else {
      <ff-tag class="dtap-other">{{ stage() }}</ff-tag>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .dtap-other {
      text-transform: uppercase;
    }
  `,
})
export class DtapChip {
  readonly stage = input.required<string>();
  protected readonly environment = computed<Environment | null>(() => {
    const stage = this.stage().toUpperCase();
    if (stage.startsWith('D')) return 'dev';
    if (stage.startsWith('T')) return 'test';
    if (stage.startsWith('A')) return 'acc';
    if (stage.startsWith('P')) return 'prod';
    return null;
  });
}
