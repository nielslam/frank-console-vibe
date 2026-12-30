import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
  validateJob,
  zoneLabel,
} from './scheduling';
import { Icon } from './wearefrank/icon';

/**
 * `/scheduler/new` en `/scheduler/edit/:group/:name`: databasejob aanmaken of wijzigen
 * (`POST /schedules`, `PUT J` multipart). Bij een fout blijven alle ingevulde waarden staan.
 */
@Component({
  selector: 'app-job-form',
  imports: [ConfirmDialog, Icon, RouterLink],
  templateUrl: './job-form.html',
  styleUrls: ['./logging.css', './scheduling.css'],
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
  readonly zone = computed(() =>
    this.context().timezone ? zoneLabel(this.context().timezone) : 'onbekend (servertijd)',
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
      .join(' en ');
    const target = [
      { label: 'Job', value: form.name.trim() },
      { label: 'Groep', value: form.group.trim() },
      { label: 'Configuratie', value: form.configuration },
      { label: 'Adapter', value: form.adapter },
      { label: 'Listener', value: form.listener },
      { label: 'Schema', value: schedule },
    ];
    if (form.locker)
      target.push({ label: 'Locker', value: form.lockkey.trim() || `lock4[${form.name.trim()}]` });
    return this.edit()
      ? {
          title: 'Job wijzigen',
          consequence:
            'Frank vervangt deze databasejob in de scheduler en in IBISSCHEDULES. De volgende uitvoering volgt het nieuwe schema.',
          target,
          confirmLabel: 'Wijzigen',
        }
      : {
          title: 'Job toevoegen',
          consequence:
            'Frank plant de job direct in en slaat hem op in IBISSCHEDULES. Hij stuurt het bericht volgens het schema naar de listener.',
          target,
          warning:
            form.cron.trim() && form.interval.trim()
              ? 'Je vult zowel cron als interval in. Frank krijgt beide; controleer na opslaan welk schema de job meldt.'
              : undefined,
          confirmLabel: 'Toevoegen',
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
                'Deze job staat in de configuratie-XML. Alleen databasejobs zijn hier te wijzigen.',
              );
            this.form.set(jobToForm(detail));
          },
          error: (error: HttpErrorResponse) => {
            this.loading.set(false);
            this.error.set(failureText(error, 'Job ophalen'));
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
        this.error.set(failureText(error, this.edit() ? 'Job wijzigen' : 'Job toevoegen'));
      },
    });
  }
}
