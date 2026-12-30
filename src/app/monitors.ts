import { plural } from './plural';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  FfButton,
  FfCheckbox,
  FfEmptyState,
  FfFormField,
  FfIconButton,
  FfPageBanner,
  FfPanel,
  FfSearch,
  FfSelect,
  FfSkeleton,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
  FfTextInput,
  type SelectOption,
} from '@frankframework/ui-angular';
import { Subscription } from 'rxjs';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { Impact, monitorImpact, withStage } from './impact';
import { failureText } from './message-store-api';
import { SchedulingApi, ServerContext } from './scheduling-api';
import {
  FILTER_LABELS,
  Monitor,
  MonitorTrigger,
  MonitorsResponse,
  TRIGGER_TYPE_LABELS,
  filterSummary,
  focusFieldById,
  formatInZone,
  toOptions,
  triggerSummary,
  zoneLabel,
} from './scheduling';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

type Pending =
  | { kind: 'raise' | 'clear' | 'delete'; monitor: Monitor }
  | { kind: 'edit'; monitor: Monitor; name: string; type: string; destinations: string[] }
  | { kind: 'delete-trigger'; monitor: Monitor; trigger: MonitorTrigger };

interface Draft {
  monitor: string;
  name: string;
  type: string;
  destinations: string[];
}

/**
 * `/monitors?configuration=…` (Monitors): monitors, alarmstatus en triggers van één configuratie.
 * Configuratie en zoekterm staan in de URL; elke actie toont configuratie en monitor vóór uitvoering.
 */
@Component({
  selector: 'app-monitors',
  imports: [
    ConfirmDialog,
    FfButton,
    FfCheckbox,
    FfEmptyState,
    FfFormField,
    FfIconButton,
    FfPageBanner,
    FfPanel,
    FfSearch,
    FfSelect,
    FfSkeleton,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    FfTextInput,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './monitors.html',
  styleUrls: ['./scheduling.css'],
})
export class Monitors implements OnInit {
  private readonly scheduling = inject(SchedulingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;

  protected readonly typeLabels = TRIGGER_TYPE_LABELS;
  protected readonly filterLabels = FILTER_LABELS;
  protected readonly filterSummary = filterSummary;

  readonly configurations = signal<string[]>([]);
  readonly configuration = signal('');
  readonly query = signal('');
  readonly data = signal<MonitorsResponse | null>(null);
  /** De gekozen configuratie blijft zichtbaar, ook als hij (nog) niet in de lijst staat. */
  readonly configurationOptions = computed<SelectOption[]>(() => {
    const names = this.configurations();
    const current = this.configuration();
    return toOptions(current && !names.includes(current) ? [...names, current] : names);
  });
  readonly typeOptions = computed<SelectOption[]>(() => toOptions(this.data()?.eventTypes ?? []));
  readonly context = signal<ServerContext>({});
  readonly error = signal('');
  readonly notice = signal('');
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly draft = signal<Draft | null>(null);
  readonly draftError = signal('');
  private readonly injector = inject(Injector);
  readonly pending = signal<Pending | null>(null);

  readonly zone = computed(() => this.context().timezone);
  readonly zoneText = computed(() => (this.zone() ? zoneLabel(this.zone()) : 'browser time'));
  readonly visible = computed(() => {
    const needle = this.query().trim().toLocaleLowerCase();
    return (this.data()?.monitors ?? [])
      .filter(
        (monitor) =>
          !needle ||
          monitor.name.toLocaleLowerCase().includes(needle) ||
          monitor.triggers.some((trigger) =>
            trigger.events.some((event) => event.toLocaleLowerCase().includes(needle)),
          ),
      )
      .sort((a, b) => Number(b.raised) - Number(a.raised) || a.name.localeCompare(b.name));
  });
  readonly raised = computed(() => (this.data()?.monitors ?? []).filter((m) => m.raised).length);

  /** Impactvoorbeeld: alarmtoestand, bestemmingen, resterende triggers. */
  readonly impact = computed<Impact | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    return withStage(
      monitorImpact({
        kind: pending.kind,
        monitor: pending.monitor,
        destinations: pending.kind === 'edit' ? pending.destinations : pending.monitor.destinations,
      }),
      {
        stage: this.frank.stage(),
        destructive: pending.kind === 'delete',
        name: pending.monitor.name,
      },
    );
  });

  readonly confirmation = computed<Confirmation | null>(() => {
    const confirmation = this.confirmationText();
    return confirmation ? { ...confirmation, impact: this.impact() } : null;
  });

  private readonly confirmationText = computed<Confirmation | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    const monitor = pending.monitor;
    const target = [
      { label: 'Configuration', value: this.configuration() },
      { label: 'Monitor', value: monitor.name },
    ];
    switch (pending.kind) {
      case 'raise':
        return {
          title: 'Raise alarm',
          consequence:
            'Frank manually puts this monitor in alarm with severity WARNING and reports it to all destinations of the monitor.',
          target: [...target, { label: 'Destinations', value: this.destinations(monitor) }],
          confirmLabel: 'Raise alarm',
          danger: true,
        };
      case 'clear':
        return {
          title: 'Clear alarm',
          consequence:
            'Frank clears the alarm state of this monitor and reports the clearing to the destinations.',
          target: [
            ...target,
            {
              label: 'Alarm',
              value:
                [monitor.alarm?.severity, monitor.alarm?.source].filter(Boolean).join(' · ') || '—',
            },
            { label: 'Destinations', value: this.destinations(monitor) },
          ],
          confirmLabel: 'Clear alarm',
        };
      case 'delete':
        return {
          title: 'Delete monitor',
          consequence: `Frank deletes the monitor and its ${plural(monitor.triggers.length, 'trigger')} from the running configuration. On reload or restart the monitor from the configuration XML comes back.`,
          target,
          confirmLabel: 'Delete',
          danger: true,
        };
      case 'edit':
        return {
          title: 'Edit monitor',
          consequence:
            'Frank changes the monitor in the running configuration. On reload or restart the configuration XML applies again.',
          target: [
            ...target,
            ...(pending.name !== monitor.name ? [{ label: 'New name', value: pending.name }] : []),
            { label: 'Type', value: pending.type },
            { label: 'Destinations', value: pending.destinations.join(', ') || 'none' },
          ],
          confirmLabel: 'Save',
        };
      case 'delete-trigger':
        return {
          title: 'Delete trigger',
          consequence:
            'Frank deletes this trigger; the events no longer count for this monitor afterwards.',
          target: [...target, { label: 'Trigger', value: triggerSummary(pending.trigger) }],
          confirmLabel: 'Delete',
          danger: true,
        };
    }
  });

  ngOnInit(): void {
    this.scheduling
      .context()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((context) => this.context.set(context));
    this.scheduling
      .configurations()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (names) => {
          this.configurations.set(names);
          this.pick();
        },
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Fetching configurations')),
      });
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.query.set(params.get('q') ?? '');
      const configuration = params.get('configuration') ?? '';
      if (configuration !== this.configuration() || !this.data()) {
        this.configuration.set(configuration);
        this.draft.set(null);
        this.notice.set('');
        this.pick();
      }
    });
  }

  /** Zonder `configuration` in de URL: eerste configuratie, zoals de bestaande console. */
  private pick(): void {
    if (!this.configuration()) {
      const first = this.configurations()[0];
      if (first)
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { configuration: first },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      return;
    }
    this.load();
  }

  can(permission: string): boolean {
    return this.frank.permissions().has(permission);
  }

  load(): void {
    const configuration = this.configuration();
    if (!configuration) return;
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.request = this.scheduling
      .monitorList(configuration)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.loading.set(false);
          this.data.set(data);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.data.set(null);
          this.error.set(failureText(error, `Fetching monitors of ${configuration}`));
        },
      });
  }

  time(epoch: number | null | undefined): string {
    return formatInZone(epoch, this.zone());
  }

  destinations(monitor: Monitor): string {
    return monitor.destinations.join(', ') || 'none';
  }

  summary(trigger: MonitorTrigger): string {
    return triggerSummary(trigger);
  }

  xmlUrl(monitor?: string): string {
    return this.scheduling.monitorXmlUrl(this.configuration(), monitor);
  }

  ask(kind: 'raise' | 'clear' | 'delete', monitor: Monitor): void {
    this.pending.set({ kind, monitor });
  }

  askDeleteTrigger(monitor: Monitor, trigger: MonitorTrigger): void {
    this.pending.set({ kind: 'delete-trigger', monitor, trigger });
  }

  startEdit(monitor: Monitor, index: number): void {
    this.draftError.set('');
    this.draft.set({
      monitor: monitor.name,
      name: monitor.name,
      type: monitor.type,
      destinations: [...monitor.destinations],
    });
    this.focusName(index);
  }

  private focusName(index: number): void {
    afterNextRender(() => focusFieldById(`monitor-name-${index}`), {
      injector: this.injector,
    });
  }

  patchDraft(patch: Partial<Draft>): void {
    this.draft.update((draft) => (draft ? { ...draft, ...patch } : draft));
  }

  toggleDestination(destination: string, on: boolean): void {
    const draft = this.draft();
    if (!draft) return;
    const set = new Set(draft.destinations);
    if (on) set.add(destination);
    else set.delete(destination);
    this.patchDraft({ destinations: [...set] });
  }

  askEdit(monitor: Monitor, index: number): void {
    const draft = this.draft();
    if (!draft) return;
    if (!draft.name.trim()) {
      this.draftError.set('Give the monitor a name.');
      this.focusName(index);
      return;
    }
    this.draftError.set('');
    this.pending.set({
      kind: 'edit',
      monitor,
      name: draft.name.trim(),
      type: draft.type,
      destinations: draft.destinations,
    });
  }

  confirm(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (!pending) return;
    const configuration = this.configuration();
    const name = pending.monitor.name;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    let request;
    let done: string;
    let what: string;
    switch (pending.kind) {
      case 'raise':
      case 'clear':
        request = this.scheduling.updateMonitor(configuration, name, { action: pending.kind });
        done =
          pending.kind === 'raise' ? `Alarm of “${name}” raised.` : `Alarm of “${name}” cleared.`;
        what = pending.kind === 'raise' ? 'Raising the alarm' : 'Clearing the alarm';
        break;
      case 'delete':
        request = this.scheduling.deleteMonitor(configuration, name);
        done = `Monitor “${name}” deleted.`;
        what = 'Deleting the monitor';
        break;
      case 'edit':
        request = this.scheduling.updateMonitor(configuration, name, {
          action: 'edit',
          name: pending.name,
          type: pending.type,
          destinations: pending.destinations,
        });
        done = `Monitor “${pending.name}” changed.`;
        what = 'Editing the monitor';
        break;
      case 'delete-trigger':
        request = this.scheduling.deleteTrigger(configuration, name, pending.trigger);
        done = `Trigger of “${name}” deleted.`;
        what = 'Deleting the trigger';
        break;
    }
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.busy.set(false);
        if (pending.kind === 'edit') this.draft.set(null);
        this.notice.set(done);
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        // Bij een mislukte wijziging blijft het concept met de ingevulde waarden open.
        if (pending.kind === 'edit') this.draftError.set(failureText(error, what));
        else this.error.set(failureText(error, what));
      },
    });
  }

  set(name: 'q' | 'configuration', value: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams:
        name === 'configuration' ? { configuration: value, q: null } : { q: value || null },
      queryParamsHandling: 'merge',
      replaceUrl: name === 'q',
    });
  }
}
