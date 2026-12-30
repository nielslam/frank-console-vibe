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
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfTextInput,
  FfTextarea,
  type SelectOption,
} from '@frankframework/ui-angular';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi, ServerInfo } from './frank-api';
import { failureText } from './message-store-api';
import { focusFieldById } from './scheduling';
import { TestingApi } from './testing-api';
import {
  FieldErrors,
  RunResult,
  STATE_TEXT,
  inputSummary,
  serviceErrors,
  serviceForm,
  stateTone,
} from './testing';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

interface Run {
  service: string;
  input: string;
  result: RunResult;
}

/**
 * `/test-service-listener` (Test a ServiceListener): lijst lezen mag iedere consolerol
 * (`getServiceListeners`), versturen alleen IbisTester (`postServiceListener`). De gekozen service
 * staat in de URL; bericht en resultaat niet.
 */
@Component({
  selector: 'app-test-service-listener',
  imports: [
    ConfirmDialog,
    FfButton,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfTextInput,
    FfTextarea,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './test-service-listener.html',
  styleUrls: ['./scheduling.css', './testing.css'],
})
export class TestServiceListener implements OnInit {
  private readonly api = inject(TestingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);

  readonly services = signal<string[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly info = signal<ServerInfo | null>(null);
  readonly service = signal('');
  readonly message = signal('');
  readonly encoding = signal('');
  readonly file = signal<File | null>(null);
  readonly submitted = signal(false);
  readonly confirmation = signal<Confirmation | null>(null);
  readonly running = signal(false);
  readonly error = signal('');
  readonly run = signal<Run | null>(null);
  readonly stateText = STATE_TEXT;
  readonly tone = stateTone;

  readonly allowed = computed(() => this.frank.permissions().has('postServiceListener'));
  /** Een service uit de URL die niet geregistreerd is, blijft zichtbaar als "(not registered)". */
  readonly serviceOptions = computed<SelectOption[]>(() => {
    const options = this.services().map((name) => ({ value: name, label: name }));
    const current = this.service();
    if (current && !this.loading() && !this.services().includes(current))
      options.push({ value: current, label: `${current} (not registered)` });
    return options;
  });
  readonly input = computed(() => ({
    service: this.service(),
    message: this.message(),
    encoding: this.encoding(),
    file: this.file(),
  }));
  readonly errors = computed<FieldErrors>(() => serviceErrors(this.input()));
  readonly shown = computed<FieldErrors>(() => (this.submitted() ? this.errors() : {}));

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((params) => this.service.set(params.get('service') ?? ''));
    this.api
      .info()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (info) => this.info.set(info), error: () => this.info.set(null) });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set('');
    this.api
      .serviceListeners()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (services) => {
          this.services.set(services);
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.loadError.set(failureText(error, 'Fetching services'));
        },
      });
  }

  chooseService(name: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { service: name || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  chooseFile(input: HTMLInputElement): void {
    this.file.set(input.files?.[0] ?? null);
  }

  clearFile(input: HTMLInputElement): void {
    input.value = '';
    this.file.set(null);
  }

  reset(fileInput: HTMLInputElement): void {
    this.message.set('');
    this.encoding.set('');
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
    if (errors.service) {
      focusFieldById('service-name');
      return;
    }
    if (errors.message) {
      focusFieldById('service-message');
      return;
    }
    const input = this.input();
    const info = this.info();
    this.confirmation.set({
      title: 'Call service',
      consequence:
        'Frank passes the message to the listener of this service, which has the linked adapter process it. Senders in that adapter can send messages or change data.',
      target: [
        ...(info
          ? [{ label: 'Environment', value: `${info.instance.name} · ${info['dtap.stage']}` }]
          : []),
        { label: 'Service', value: input.service },
        { label: 'Input', value: inputSummary(input) },
      ],
      warning: ['ACC', 'PRD'].includes(info?.['dtap.stage'] ?? '')
        ? `This is ${info!['dtap.stage']}: side effects reach real systems.`
        : undefined,
      confirmLabel: 'Call',
    });
  }

  confirm(): void {
    this.confirmation.set(null);
    const input = this.input();
    this.running.set(true);
    this.run.set(null);
    this.api
      .runServiceListener(serviceForm(input))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (result) => {
          this.running.set(false);
          this.run.set({ service: input.service, input: inputSummary(input), result });
          this.afterRender(() => document.querySelector<HTMLElement>('#service-result')?.focus());
        },
        error: (error: HttpErrorResponse) => {
          this.running.set(false);
          this.error.set(failureText(error, 'Calling the service'));
        },
      });
  }

  /** Focus pas verplaatsen nadat Angular het nieuwe element heeft getekend. */
  private afterRender(action: () => void): void {
    afterNextRender(action, { injector: this.injector });
  }
}
