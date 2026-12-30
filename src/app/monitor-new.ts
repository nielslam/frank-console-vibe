import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  FfButton,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfTextInput,
  type SelectOption,
} from '@frankframework/ui-angular';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { failureText } from './message-store-api';
import { SchedulingApi } from './scheduling-api';
import { toOptions } from './scheduling';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/** `/monitors/new?configuration=…`: monitor aanmaken (`POST M`, JSON `{name}`). */
@Component({
  selector: 'app-monitor-new',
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
    <wf-page-header
      heading="Add Monitor"
      context="Create an empty monitor; then add triggers and destinations."
    />
    <p class="back">
      <a routerLink="/monitors" [queryParams]="back()"
        ><wf-icon name="back" [size]="16" />Back to Monitors</a
      >
    </p>
    @if (error()) {
      <ff-page-banner status="error" [title]="error()" />
    }
    <form ff-panel class="sched-form" novalidate (submit)="$event.preventDefault(); ask()">
      <div class="settings-grid">
        <ff-form-field
          label="Configuration"
          [error]="
            touched() && !configuration()
              ? 'Choose the configuration the monitor belongs to.'
              : null
          "
        >
          <ff-select
            placeholder="Choose a configuration"
            [options]="configurationOptions()"
            [value]="configuration() || null"
            (valueChange)="configuration.set($event ?? '')"
          />
        </ff-form-field>
        <ff-form-field
          label="Name"
          help="Unique within the configuration."
          [error]="touched() && !name().trim() ? 'Give the monitor a name.' : null"
        >
          <input
            ff-input
            type="text"
            autocomplete="off"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
          />
        </ff-form-field>
      </div>
      <div class="form-actions">
        <a ff-button variant="secondary" routerLink="/monitors" [queryParams]="back()">Cancel</a>
        <button ff-button type="submit" [disabled]="busy()">Add</button>
      </div>
    </form>
    <app-confirm-dialog
      [confirmation]="confirmation()"
      (confirmed)="submit()"
      (cancelled)="confirming.set(false)"
    />
  `,
  styleUrls: ['./scheduling.css'],
})
export class MonitorNew implements OnInit {
  private readonly scheduling = inject(SchedulingApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly configurations = signal<string[]>([]);
  readonly configuration = signal('');
  readonly name = signal('');
  readonly touched = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly confirming = signal(false);
  /** De configuratie uit de URL blijft zichtbaar, ook als de lijst nog laadt. */
  readonly configurationOptions = computed<SelectOption[]>(() => {
    const names = this.configurations();
    const current = this.configuration();
    return toOptions(current && !names.includes(current) ? [...names, current] : names);
  });
  readonly back = computed(() =>
    this.configuration() ? { configuration: this.configuration() } : {},
  );
  readonly confirmation = computed<Confirmation | null>(() =>
    this.confirming()
      ? {
          title: 'Add Monitor',
          consequence:
            'Frank adds the monitor to the running configuration. It is not in the configuration XML and disappears on reload or restart.',
          target: [
            { label: 'Configuration', value: this.configuration() },
            { label: 'Monitor', value: this.name().trim() },
          ],
          confirmLabel: 'Add',
        }
      : null,
  );

  ngOnInit(): void {
    this.configuration.set(this.route.snapshot.queryParamMap.get('configuration') ?? '');
    this.scheduling
      .configurations()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (names) => this.configurations.set(names), error: () => undefined });
  }

  ask(): void {
    this.touched.set(true);
    if (this.configuration() && this.name().trim()) this.confirming.set(true);
  }

  submit(): void {
    this.confirming.set(false);
    this.busy.set(true);
    this.error.set('');
    const configuration = this.configuration();
    const name = this.name().trim();
    this.scheduling
      .addMonitor(configuration, name)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () =>
          void this.router.navigate(['/monitors'], { queryParams: { configuration, q: name } }),
        error: (error: HttpErrorResponse) => {
          this.busy.set(false);
          this.error.set(failureText(error, 'Adding the monitor'));
        },
      });
  }
}
