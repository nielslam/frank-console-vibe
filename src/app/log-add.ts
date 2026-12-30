import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { LoggingApi } from './logging-api';
import { LEVELS } from './logging';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfTextInput,
  SelectOption,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/** Pakket- of klassenaam zoals Log4j2 die verwacht: segmenten gescheiden door punten. */
export function validLoggerName(name: string): boolean {
  return /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(name.trim());
}

/** `/logging/settings/add`: logger toevoegen (`POST /server/logging/settings`, multipart). */
@Component({
  selector: 'app-log-add',
  imports: [
    ConfirmDialog,
    FfButton,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfTextInput,
    Icon,
    PageHeader,
    RouterLink,
  ],
  template: `
    <wf-page-header heading="Add Logger">
      <span context
        >Add a log definition for a package or class. Reconfiguring removes it again.</span
      >
    </wf-page-header>
    <p class="back">
      <a routerLink="/logging/settings"><wf-icon name="back" [size]="16" />Back to Log Settings</a>
    </p>
    @if (error()) {
      <ff-page-banner class="gap" status="error" [title]="error()" />
    }
    <form ff-panel class="card" (submit)="$event.preventDefault(); ask()">
      <div class="settings-grid">
        <ff-form-field
          label="Logger name"
          help="Package or fully qualified class name."
          [error]="
            touched() && !valid()
              ? 'Use a package or class name, such as org.frankframework.http.'
              : null
          "
        >
          <input
            ff-input
            type="text"
            autocomplete="off"
            spellcheck="false"
            placeholder="org.frankframework.http"
            [value]="logger()"
            (input)="logger.set($any($event.target).value)"
            (blur)="touched.set(true)"
          />
        </ff-form-field>
        <ff-form-field label="Level">
          <ff-select
            [options]="levelOptions"
            [value]="level()"
            (valueChange)="level.set($event ?? 'INFO')"
          />
        </ff-form-field>
      </div>
      <div class="form-actions">
        <a ff-button variant="secondary" routerLink="/logging/settings">Cancel</a>
        <button ff-button type="submit" [disabled]="busy()">Add</button>
      </div>
    </form>
    <app-confirm-dialog
      [confirmation]="confirmation()"
      (confirmed)="submit()"
      (cancelled)="confirming.set(false)"
    />
  `,
  styleUrl: './logging.css',
})
export class LogAdd {
  private readonly logging = inject(LoggingApi);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  protected readonly levelOptions: SelectOption[] = LEVELS.map((level) => ({
    value: level,
    label: level,
  }));
  readonly logger = signal('');
  readonly level = signal('INFO');
  readonly touched = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly confirming = signal(false);
  readonly valid = computed(() => validLoggerName(this.logger()));
  readonly confirmation = computed<Confirmation | null>(() =>
    this.confirming()
      ? {
          title: 'Add Logger',
          consequence:
            'Frank immediately adds a log definition to the runtime log configuration. Reconfiguring or restarting removes it again.',
          target: [
            { label: 'Logger', value: this.logger().trim() },
            { label: 'Level', value: this.level() },
          ],
          warning: /TRACE|DEBUG/.test(this.level())
            ? 'DEBUG and TRACE can produce many log lines and sensitive data.'
            : undefined,
          confirmLabel: 'Add',
        }
      : null,
  );

  ask(): void {
    this.touched.set(true);
    if (this.valid()) this.confirming.set(true);
  }

  submit(): void {
    this.confirming.set(false);
    this.busy.set(true);
    this.error.set('');
    this.logging
      .addLogger(this.logger().trim(), this.level())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () =>
          void this.router.navigate(['/logging/settings'], {
            queryParams: { q: this.logger().trim() },
          }),
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.error.set(failureText(error, 'Adding the logger'));
        },
      });
  }
}
