import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  FfButton,
  FfCheckbox,
  FfEmptyState,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfRadioGroup,
  FfSelect,
  FfSkeleton,
  FfTextInput,
  type SelectOption,
} from '@frankframework/ui-angular';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { SchedulingApi } from './scheduling-api';
import {
  EMPTY_TRIGGER,
  FILTER_LABELS,
  MonitorEvents,
  TRIGGER_TYPES,
  TRIGGER_TYPE_LABELS,
  TriggerForm,
  adaptersFor,
  filterSummary,
  sourcesFor,
  triggerPayload,
  toOptions,
  triggerToForm,
  validateTrigger,
} from './scheduling';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/**
 * `/monitors/:monitor/triggers/new` en `/monitors/:monitor/triggers/:trigger` met
 * `?configuration=…`: trigger toevoegen of wijzigen (`POST`/`PUT .../triggers`, JSON).
 */
@Component({
  selector: 'app-trigger-form',
  imports: [
    ConfirmDialog,
    FfButton,
    FfCheckbox,
    FfEmptyState,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfRadioGroup,
    FfSelect,
    FfSkeleton,
    FfTextInput,
    Icon,
    PageHeader,
    RouterLink,
  ],
  templateUrl: './trigger-form.html',
  styleUrls: ['./scheduling.css'],
})
export class TriggerFormPage implements OnInit {
  private readonly scheduling = inject(SchedulingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  protected readonly types = TRIGGER_TYPES;
  protected readonly typeLabels = TRIGGER_TYPE_LABELS;
  protected readonly filters = ['NONE', 'ADAPTER', 'SOURCE'] as const;
  protected readonly filterLabels = FILTER_LABELS;
  protected readonly typeOptions: SelectOption[] = TRIGGER_TYPES.map((type) => ({
    value: type,
    label: `${TRIGGER_TYPE_LABELS[type]} (${type})`,
  }));
  protected readonly filterOptions: SelectOption[] = this.filters.map((filter) => ({
    value: filter,
    label: FILTER_LABELS[filter],
  }));

  readonly configuration = signal('');
  readonly monitor = signal('');
  readonly id = signal<number | null>(null);
  readonly form = signal<TriggerForm>({ ...EMPTY_TRIGGER });
  readonly events = signal<MonitorEvents>({});
  readonly severities = signal<string[]>(['HARMLESS', 'WARNING', 'CRITICAL', 'FATAL']);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly confirming = signal(false);

  readonly edit = computed(() => this.id() !== null);
  readonly severityOptions = computed<SelectOption[]>(() => toOptions(this.severities()));
  readonly eventNames = computed(() =>
    Object.keys(this.events()).sort((a, b) => a.localeCompare(b)),
  );
  readonly adapterChoices = computed(() => adaptersFor(this.events(), this.form().events));
  readonly sourceChoices = computed(() => sourcesFor(this.events(), this.form().events));
  readonly errors = computed(() => validateTrigger(this.form()));
  readonly shown = computed(() => (this.submitted() ? this.errors() : {}));
  readonly back = computed(() => ({ configuration: this.configuration(), q: this.monitor() }));
  readonly allowed = computed(() =>
    this.frank.permissions().has(this.edit() ? 'updateTrigger' : 'addTrigger'),
  );

  readonly confirmation = computed<Confirmation | null>(() => {
    if (!this.confirming()) return null;
    const form = this.form();
    const payload = triggerPayload(form) as {
      sources?: Record<string, string[]>;
      adapters?: string[];
    };
    const scope = filterSummary({
      filter: form.filter,
      sources:
        form.filter === 'ADAPTER'
          ? Object.fromEntries(form.adapters.map((adapter) => [adapter, []]))
          : payload.sources,
    });
    return {
      title: this.edit() ? 'Edit Trigger' : 'Add Trigger',
      consequence: this.edit()
        ? 'Frank changes the trigger in the running configuration; from now on these events and sources count for the monitor.'
        : 'Frank adds the trigger to the monitor; from now on these events make the monitor go off or clear.',
      target: [
        { label: 'Configuration', value: this.configuration() },
        { label: 'Monitor', value: this.monitor() },
        ...(this.edit() ? [{ label: 'Trigger', value: '#' + this.id() }] : []),
        {
          label: 'Type and severity',
          value: `${TRIGGER_TYPE_LABELS[form.type] ?? form.type} · ${form.severity}`,
        },
        { label: 'Events', value: form.events.join(', ') },
        {
          label: 'Threshold',
          value: form.threshold > 0 ? `${form.threshold}× within ${form.period} s` : 'Every event',
        },
        { label: 'Filter', value: scope },
      ],
      warning:
        'Changes apply until reload or restart; after that the configuration XML applies again.',
      confirmLabel: this.edit() ? 'Save' : 'Add',
    };
  });

  ngOnInit(): void {
    const params = this.route.snapshot.paramMap;
    const configuration = this.route.snapshot.queryParamMap.get('configuration') ?? '';
    const monitor = params.get('monitor') ?? '';
    const trigger = params.get('trigger');
    this.configuration.set(configuration);
    this.monitor.set(monitor);
    if (!configuration) {
      this.loading.set(false);
      this.error.set(
        'Open this trigger from Monitors; the configuration is missing from the address.',
      );
      return;
    }
    const id = trigger === null || trigger === 'new' ? null : Number(trigger);
    if (id !== null && !Number.isInteger(id)) {
      this.loading.set(false);
      this.error.set('Unknown trigger.');
      return;
    }
    this.id.set(id);
    const request =
      id === null
        ? this.scheduling.triggerOptions(configuration, monitor)
        : this.scheduling.trigger(configuration, monitor, id);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (data) => {
        this.loading.set(false);
        this.events.set(data.events ?? {});
        if (data.severities?.length) this.severities.set(data.severities);
        this.form.set(triggerToForm(data.trigger));
      },
      error: (error: HttpErrorResponse) => {
        this.loading.set(false);
        this.error.set(
          failureText(error, id === null ? 'Fetching the monitor' : 'Fetching the trigger'),
        );
      },
    });
  }

  update<K extends keyof TriggerForm>(field: K, value: TriggerForm[K]): void {
    this.form.update((form) => ({ ...form, [field]: value }));
  }

  /** Andere events: adapters en bronnen die niet meer meedoen vallen weg. */
  toggleEvent(event: string, on: boolean): void {
    this.form.update((form) => {
      const events = on ? [...form.events, event] : form.events.filter((item) => item !== event);
      const adapters = new Set(adaptersFor(this.events(), events));
      const sources = new Set(sourcesFor(this.events(), events).map((item) => item.key));
      return {
        ...form,
        events,
        adapters: form.adapters.filter((item) => adapters.has(item)),
        sources: form.sources.filter((item) => sources.has(item)),
      };
    });
  }

  toggle(field: 'adapters' | 'sources', value: string, on: boolean): void {
    this.form.update((form) => ({
      ...form,
      [field]: on ? [...form[field], value] : form[field].filter((item) => item !== value),
    }));
  }

  number(field: 'threshold' | 'period', value: string): void {
    this.update(field, value.trim() === '' ? 0 : Number(value));
  }

  ask(): void {
    this.submitted.set(true);
    if (!Object.keys(this.errors()).length) this.confirming.set(true);
    else
      // Eerste ongeldige control; bij een keuzelijst het eerste vinkje (ff-checkbox kent geen aria-invalid).
      setTimeout(() =>
        document
          .querySelector<HTMLElement>('[aria-invalid="true"], .choice-list--invalid input')
          ?.focus(),
      );
  }

  submit(): void {
    this.confirming.set(false);
    this.busy.set(true);
    this.error.set('');
    const body = triggerPayload(this.form());
    const id = this.id();
    const request =
      id === null
        ? this.scheduling.addTrigger(this.configuration(), this.monitor(), body)
        : this.scheduling.updateTrigger(this.configuration(), this.monitor(), id, body);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => void this.router.navigate(['/monitors'], { queryParams: this.back() }),
      error: (error: HttpErrorResponse) => {
        // Ingevulde waarden blijven staan; Frank meldt de reden (bijvoorbeeld periode bij drempel).
        this.busy.set(false);
        this.error.set(failureText(error, this.edit() ? 'Edit Trigger' : 'Add Trigger'));
      },
    });
  }
}
