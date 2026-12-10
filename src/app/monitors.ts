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
import { Subscription } from 'rxjs';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { SchedulingApi, ServerContext } from './scheduling-api';
import {
  FILTER_LABELS,
  Monitor,
  MonitorTrigger,
  MonitorsResponse,
  TRIGGER_TYPE_LABELS,
  filterSummary,
  formatInZone,
  triggerSummary,
  zoneLabel,
} from './scheduling';
import { Icon } from './wearefrank/icon';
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
  imports: [ConfirmDialog, Icon, RouterLink, StatusChip],
  templateUrl: './monitors.html',
  styleUrls: ['./logging.css', './scheduling.css'],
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
  readonly zoneText = computed(() => (this.zone() ? zoneLabel(this.zone()) : 'browsertijd'));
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

  readonly confirmation = computed<Confirmation | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    const monitor = pending.monitor;
    const target = [
      { label: 'Configuratie', value: this.configuration() },
      { label: 'Monitor', value: monitor.name },
    ];
    switch (pending.kind) {
      case 'raise':
        return {
          title: 'Alarm activeren',
          consequence:
            'Frank zet deze monitor handmatig in alarm met ernst WARNING en meldt dat aan alle bestemmingen van de monitor.',
          target: [...target, { label: 'Bestemmingen', value: this.destinations(monitor) }],
          confirmLabel: 'Alarm activeren',
          danger: true,
        };
      case 'clear':
        return {
          title: 'Alarm wissen',
          consequence:
            'Frank wist de alarmstatus van deze monitor en meldt het herstel aan de bestemmingen.',
          target: [
            ...target,
            {
              label: 'Alarm',
              value:
                [monitor.alarm?.severity, monitor.alarm?.source].filter(Boolean).join(' · ') || '—',
            },
            { label: 'Bestemmingen', value: this.destinations(monitor) },
          ],
          confirmLabel: 'Alarm wissen',
        };
      case 'delete':
        return {
          title: 'Monitor verwijderen',
          consequence: `Frank verwijdert de monitor en zijn ${monitor.triggers.length} trigger(s) uit de draaiende configuratie. Bij herladen of herstarten komt de monitor uit de configuratie-XML terug.`,
          target,
          confirmLabel: 'Verwijderen',
          danger: true,
        };
      case 'edit':
        return {
          title: 'Monitor wijzigen',
          consequence:
            'Frank past de monitor in de draaiende configuratie aan. Bij herladen of herstarten geldt de configuratie-XML weer.',
          target: [
            ...target,
            ...(pending.name !== monitor.name
              ? [{ label: 'Nieuwe naam', value: pending.name }]
              : []),
            { label: 'Type', value: pending.type },
            { label: 'Bestemmingen', value: pending.destinations.join(', ') || 'geen' },
          ],
          confirmLabel: 'Wijzigen',
        };
      case 'delete-trigger':
        return {
          title: 'Trigger verwijderen',
          consequence:
            'Frank verwijdert deze trigger; de events tellen daarna niet meer mee voor deze monitor.',
          target: [...target, { label: 'Trigger', value: triggerSummary(pending.trigger) }],
          confirmLabel: 'Verwijderen',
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
          this.error.set(failureText(error, 'Configuraties ophalen')),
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
          this.error.set(failureText(error, `Monitors van ${configuration} ophalen`));
        },
      });
  }

  time(epoch: number | null | undefined): string {
    return formatInZone(epoch, this.zone());
  }

  destinations(monitor: Monitor): string {
    return monitor.destinations.join(', ') || 'geen';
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
    afterNextRender(
      () => document.getElementById(`monitor-name-${index}`)?.focus(),
      { injector: this.injector },
    );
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
      this.draftError.set('Geef de monitor een naam.');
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
          pending.kind === 'raise'
            ? `Alarm van “${name}” geactiveerd.`
            : `Alarm van “${name}” gewist.`;
        what = pending.kind === 'raise' ? 'Alarm activeren' : 'Alarm wissen';
        break;
      case 'delete':
        request = this.scheduling.deleteMonitor(configuration, name);
        done = `Monitor “${name}” verwijderd.`;
        what = 'Monitor verwijderen';
        break;
      case 'edit':
        request = this.scheduling.updateMonitor(configuration, name, {
          action: 'edit',
          name: pending.name,
          type: pending.type,
          destinations: pending.destinations,
        });
        done = `Monitor “${pending.name}” gewijzigd.`;
        what = 'Monitor wijzigen';
        break;
      case 'delete-trigger':
        request = this.scheduling.deleteTrigger(configuration, name, pending.trigger);
        done = `Trigger van “${name}” verwijderd.`;
        what = 'Trigger verwijderen';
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
