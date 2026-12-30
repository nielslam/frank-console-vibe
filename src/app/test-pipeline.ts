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
  FfFormField,
  FfIconButton,
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
  FfTextInput,
  FfTextarea,
  type SelectOption,
} from '@frankframework/ui-angular';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi, ServerInfo } from './frank-api';
import { failureText } from './message-store-api';
import { RecentTargets } from './recent-targets';
import { focusFieldById } from './scheduling';
import { AdapterChoice, TestingApi } from './testing-api';
import {
  FieldErrors,
  RunResult,
  STATE_TEXT,
  SessionKey,
  inputSummary,
  pipelineErrors,
  pipelineForm,
  stateTone,
  zipResults,
} from './testing';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

interface Run {
  configuration: string;
  adapter: string;
  input: string;
  result: RunResult;
}

/**
 * `/test-pipeline` (Test a PipeLine): stuurt een bericht rechtstreeks naar de pipeline van een
 * adapter. Configuratie en adapter staan in de URL zodat de context deelbaar is; bericht,
 * sessiesleutels en resultaat nooit (die kunnen payload bevatten). Frank toetst IbisTester.
 */
@Component({
  selector: 'app-test-pipeline',
  imports: [
    ConfirmDialog,
    FfButton,
    FfFormField,
    FfIconButton,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    FfTextInput,
    FfTextarea,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './test-pipeline.html',
  styleUrls: ['./scheduling.css', './testing.css'],
})
export class TestPipeline implements OnInit {
  private readonly api = inject(TestingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly recentTargets = inject(RecentTargets);
  readonly recent = this.recentTargets.items;

  readonly adapters = signal<AdapterChoice[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly info = signal<ServerInfo | null>(null);
  readonly configuration = signal('');
  readonly adapter = signal('');
  readonly message = signal('');
  /** Bericht vooraf ingevuld vanuit een foutbericht (Investigate of Test again). */
  readonly preloaded = signal(false);
  readonly encoding = signal('');
  readonly file = signal<File | null>(null);
  readonly sessionKeys = signal<SessionKey[]>([]);
  readonly submitted = signal(false);
  readonly confirmation = signal<Confirmation | null>(null);
  readonly running = signal(false);
  readonly error = signal('');
  readonly run = signal<Run | null>(null);
  readonly copied = signal(false);
  readonly stateText = STATE_TEXT;
  readonly tone = stateTone;

  readonly allowed = computed(() => this.frank.permissions().has('testPipeLine'));
  readonly configurations = computed(() =>
    [...new Set(this.adapters().map((adapter) => adapter.configuration))].sort((a, b) =>
      a.localeCompare(b),
    ),
  );
  readonly choices = computed(() =>
    this.adapters().filter((adapter) => adapter.configuration === this.configuration()),
  );
  readonly selected = computed(() =>
    this.choices().find((adapter) => adapter.name === this.adapter()),
  );
  /** Een configuratie of adapter uit de URL die niet (meer) bestaat, blijft zichtbaar als "(unknown)". */
  readonly configurationOptions = computed<SelectOption[]>(() => {
    const options = this.configurations().map((name) => ({ value: name, label: name }));
    const current = this.configuration();
    if (current && !this.loading() && !this.configurations().includes(current))
      options.push({ value: current, label: `${current} (unknown)` });
    return options;
  });
  readonly adapterOptions = computed<SelectOption[]>(() => {
    const options = this.choices().map((choice) => ({ value: choice.name, label: choice.name }));
    const current = this.adapter();
    if (current && !this.loading() && !this.selected())
      options.push({ value: current, label: `${current} (unknown)` });
    return options;
  });
  readonly input = computed(() => ({
    configuration: this.configuration(),
    adapter: this.adapter(),
    message: this.message(),
    encoding: this.encoding(),
    file: this.file(),
    sessionKeys: this.sessionKeys(),
  }));
  readonly errors = computed<FieldErrors>(() => pipelineErrors(this.input()));
  /** Fouten pas na verzenden tonen, zoals in de andere formulieren. */
  readonly shown = computed<FieldErrors>(() => (this.submitted() ? this.errors() : {}));
  readonly zip = computed(() => {
    const run = this.run();
    return run && run.input.startsWith('ZIP') ? zipResults(run.result.result ?? '') : null;
  });

  ngOnInit(): void {
    // "Opnieuw testen" vanuit een bericht geeft de inhoud via routerstatus mee, nooit via de URL.
    const replay: unknown = history.state?.message;
    if (typeof replay === 'string') {
      this.message.set(replay);
      this.preloaded.set(true);
    }
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.configuration.set(params.get('configuration') ?? '');
      this.adapter.set(params.get('adapter') ?? '');
    });
    this.api
      .info()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (info) => this.info.set(info), error: () => this.info.set(null) });
    this.api
      .adapters()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (adapters) => {
          this.adapters.set(adapters);
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.loadError.set(failureText(error, 'Fetching adapters'));
        },
      });
  }

  chooseConfiguration(name: string): void {
    this.navigate({ configuration: name || null, adapter: null });
  }

  chooseAdapter(name: string): void {
    this.navigate({ adapter: name || null });
  }

  chooseFile(input: HTMLInputElement): void {
    this.file.set(input.files?.[0] ?? null);
  }

  clearFile(input: HTMLInputElement): void {
    input.value = '';
    this.file.set(null);
  }

  addSessionKey(): void {
    this.sessionKeys.update((keys) => [...keys, { key: '', value: '' }]);
    this.afterRender(() => focusFieldById(`session-key-${this.sessionKeys().length - 1}`));
  }

  updateSessionKey(index: number, field: keyof SessionKey, value: string): void {
    this.sessionKeys.update((keys) =>
      keys.map((row, position) => (position === index ? { ...row, [field]: value } : row)),
    );
  }

  removeSessionKey(index: number): void {
    this.sessionKeys.update((keys) => keys.filter((_, position) => position !== index));
    this.afterRender(() => document.querySelector<HTMLButtonElement>('#session-key-add')?.focus());
  }

  reset(fileInput: HTMLInputElement): void {
    this.message.set('');
    this.encoding.set('');
    this.sessionKeys.set([]);
    this.clearFile(fileInput);
    this.submitted.set(false);
    this.error.set('');
    this.run.set(null);
  }

  ask(): void {
    if (!this.allowed()) return;
    this.submitted.set(true);
    this.error.set('');
    const errors = this.errors();
    const first = (['configuration', 'adapter', 'sessionKeys'] as const).find((key) => errors[key]);
    if (first) {
      focusFieldById(first === 'sessionKeys' ? 'session-key-0' : `pipeline-${first}`);
      return;
    }
    const input = this.input();
    const info = this.info();
    const keys = input.sessionKeys.filter((row) => row.key.trim()).map((row) => row.key.trim());
    this.confirmation.set({
      title: 'Run pipeline',
      consequence:
        'Frank runs the pipeline of this adapter directly, bypassing the receiver. Senders in the pipeline can send messages or change data.',
      target: [
        ...(info
          ? [{ label: 'Environment', value: `${info.instance.name} · ${info['dtap.stage']}` }]
          : []),
        { label: 'Configuration', value: input.configuration },
        { label: 'Adapter', value: input.adapter },
        { label: 'Input', value: inputSummary(input) },
        ...(keys.length ? [{ label: 'Session keys', value: keys.join(', ') }] : []),
      ],
      warning: ['ACC', 'PRD'].includes(info?.['dtap.stage'] ?? '')
        ? `This is ${info!['dtap.stage']}: side effects reach real systems.`
        : undefined,
      confirmLabel: 'Run',
    });
  }

  confirm(): void {
    this.confirmation.set(null);
    if (!this.allowed()) return;
    const input = this.input();
    const summary = inputSummary(input);
    // Alleen configuratie en adapter onthouden; bericht en sessiesleutels nooit.
    this.recentTargets.add(input.configuration, input.adapter);
    this.running.set(true);
    this.run.set(null);
    this.api
      .runPipeline(pipelineForm(input))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.running.set(false);
          this.run.set({
            configuration: input.configuration,
            adapter: input.adapter,
            input: summary,
            result,
          });
          this.afterRender(() => document.querySelector<HTMLElement>('#pipeline-result')?.focus());
        },
        error: (error: HttpErrorResponse) => {
          this.running.set(false);
          this.error.set(failureText(error, 'Testing the pipeline'));
        },
      });
  }

  async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.copied.set(false);
    }
  }

  download(run: Run): void {
    const blob = new Blob([run.result.result ?? ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${run.adapter}-result.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  private navigate(params: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: params,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Focus pas verplaatsen nadat Angular het nieuwe element heeft getekend. */
  private afterRender(action: () => void): void {
    afterNextRender(action, { injector: this.injector });
  }
}
