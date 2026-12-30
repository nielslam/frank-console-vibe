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
  FfSelect,
  FfSkeleton,
  FfTextInput,
  FfTextarea,
  type SelectOption,
} from '@frankframework/ui-angular';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { AdapterOption, SchedulingApi, ServerContext } from './scheduling-api';
import {
  EMPTY_JOB,
  JobForm,
  formatInterval,
  jobFormData,
  jobToForm,
  toOptions,
  validateJob,
  zoneLabel,
} from './scheduling';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/**
 * `/scheduler/new` en `/scheduler/edit/:group/:name`: databasejob aanmaken of wijzigen
 * (`POST /schedules`, `PUT J` multipart). Bij een fout blijven alle ingevulde waarden staan.
 */
@Component({
  selector: 'app-job-form',
  imports: [
    ConfirmDialog,
    FfButton,
    FfCheckbox,
    FfEmptyState,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfSkeleton,
    FfTextInput,
    FfTextarea,
    Icon,
    PageHeader,
    RouterLink,
  ],
  templateUrl: './job-form.html',
  styleUrls: ['./scheduling.css'],
})
export class JobFormPage implements OnInit {
  private readonly scheduling = inject(SchedulingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly edit = signal(false);
  /** Oorspronkelijke sleutel; Frank wijzigt altijd de job onder dit pad. */
  readonly key = signal<{ group: string; name: string } | null>(null);
  readonly form = signal<JobForm>({ ...EMPTY_JOB });
  readonly adapters = signal<AdapterOption[]>([]);
  readonly context = signal<ServerContext>({});
  readonly loading = signal(true);
  readonly notEditable = signal('');
  readonly error = signal('');
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly confirming = signal(false);

  readonly errors = computed(() => validateJob(this.form()));
  readonly shown = computed(() => (this.submitted() ? this.errors() : {}));
  readonly configurations = computed(() => {
    const names = new Set(this.adapters().map((adapter) => adapter.configuration));
    if (this.form().configuration) names.add(this.form().configuration);
    return [...names].sort((a, b) => a.localeCompare(b));
  });
  readonly adapterChoices = computed(() =>
    this.adapters()
      .filter((adapter) => adapter.configuration === this.form().configuration)
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  readonly listenerChoices = computed(() => {
    const adapter = this.adapterChoices().find((item) => item.name === this.form().adapter);
    const listeners = adapter?.listeners ?? [];
    const current = this.form().listener;
    return current && !listeners.includes(current) ? [...listeners, current] : listeners;
  });
  readonly configurationOptions = computed<SelectOption[]>(() => toOptions(this.configurations()));
  /** Een opgeslagen adapter die niet (meer) geladen is, blijft zichtbaar. */
  readonly adapterOptions = computed<SelectOption[]>(() => {
    const current = this.form().adapter;
    const names = this.adapterChoices().map((option) => option.name);
    return toOptions(current && !names.length ? [current] : names);
  });
  readonly listenerOptions = computed<SelectOption[]>(() => toOptions(this.listenerChoices()));
  readonly zone = computed(() =>
    this.context().timezone ? zoneLabel(this.context().timezone) : 'unknown (server time)',
  );
  readonly intervalText = computed(() => {
    const value = this.form().interval.trim();
    return /^\d+$/.test(value) ? formatInterval(Number(value)) : '';
  });
  readonly allowed = computed(() =>
    this.frank.permissions().has(this.edit() ? 'updateSchedule' : 'createSchedule'),
  );

  readonly confirmation = computed<Confirmation | null>(() => {
    if (!this.confirming()) return null;
    const form = this.form();
    const schedule = [
      form.cron.trim() ? `cron ${form.cron.trim()} (${this.zone()})` : '',
      form.interval.trim() ? `${this.intervalText()} (${form.interval.trim()} ms)` : '',
    ]
      .filter(Boolean)
      .join(' and ');
    const target = [
      { label: 'Job', value: form.name.trim() },
      { label: 'Group', value: form.group.trim() },
      { label: 'Configuration', value: form.configuration },
      { label: 'Adapter', value: form.adapter },
      { label: 'Listener', value: form.listener },
      { label: 'Schedule', value: schedule },
    ];
    if (form.locker)
      target.push({ label: 'Locker', value: form.lockkey.trim() || `lock4[${form.name.trim()}]` });
    return this.edit()
      ? {
          title: 'Edit Job',
          consequence:
            'Frank replaces this database job in the scheduler and in IBISSCHEDULES. The next run follows the new schedule.',
          target,
          confirmLabel: 'Save',
        }
      : {
          title: 'Add Job',
          consequence:
            'Frank schedules the job right away and stores it in IBISSCHEDULES. It sends the message to the listener according to the schedule.',
          target,
          warning:
            form.cron.trim() && form.interval.trim()
              ? 'You entered both cron and interval. Frank receives both; check after saving which schedule the job reports.'
              : undefined,
          confirmLabel: 'Add',
        };
  });

  ngOnInit(): void {
    const params = this.route.snapshot.paramMap;
    const group = params.get('group');
    const name = params.get('name');
    this.scheduling
      .context()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((context) => this.context.set(context));
    this.scheduling
      .adapterOptions()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (adapters) => this.adapters.set(adapters),
        error: () => this.adapters.set([]),
      });
    if (group !== null && name !== null) {
      this.edit.set(true);
      this.key.set({ group, name });
      this.scheduling
        .jobDetail(group, name)
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (detail) => {
            this.loading.set(false);
            if (detail.type !== 'DATABASE')
              this.notEditable.set(
                'This job is defined in the configuration XML. Only database jobs can be edited here.',
              );
            this.form.set(jobToForm(detail));
          },
          error: (error: HttpErrorResponse) => {
            this.loading.set(false);
            this.error.set(failureText(error, 'Fetching the job'));
          },
        });
    } else {
      const query = this.route.snapshot.queryParamMap;
      this.form.update((form) => ({
        ...form,
        group: query.get('group') ?? '',
        configuration: query.get('configuration') ?? '',
      }));
      this.loading.set(false);
    }
  }

  update<K extends keyof JobForm>(field: K, value: JobForm[K]): void {
    this.form.update((form) => {
      const next = { ...form, [field]: value };
      // Keuzes hangen van elkaar af: andere configuratie wist adapter en listener.
      if (field === 'configuration') {
        next.adapter = '';
        next.listener = '';
      }
      if (field === 'adapter') {
        const listeners =
          this.adapters().find(
            (adapter) => adapter.configuration === next.configuration && adapter.name === value,
          )?.listeners ?? [];
        next.listener = listeners.length === 1 ? listeners[0] : '';
      }
      return next;
    });
  }

  ask(): void {
    this.submitted.set(true);
    if (!Object.keys(this.errors()).length) this.confirming.set(true);
    else
      setTimeout(() =>
        (document.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus(),
      );
  }

  submit(): void {
    this.confirming.set(false);
    this.busy.set(true);
    this.error.set('');
    const form = this.form();
    const key = this.key();
    const request = key
      ? this.scheduling.updateJob(key.group, key.name, jobFormData(form, true))
      : this.scheduling.createJob(jobFormData(form, false));
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () =>
        void this.router.navigate(['/scheduler'], {
          queryParams: { group: key?.group ?? form.group.trim(), q: key?.name ?? form.name.trim() },
        }),
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(failureText(error, this.edit() ? 'Editing the job' : 'Adding the job'));
      },
    });
  }
}
