import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  afterEveryRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ConfigurationsApi } from './configurations-api';
import {
  ACCEPTED_EXTENSIONS,
  ConfigurationInfo,
  UploadOutcome,
  checkUpload,
  formatBytes,
  hasVersions,
  parseBuildInfo,
  uploadFailure,
  uploadOutcomes,
  zipEntries,
  zipText,
} from './configurations';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText, isDenied } from './message-store-api';
import {
  FfButton,
  FfCheckbox,
  FfCode,
  FfFileDropArea,
  FfFormField,
  FfPageBanner,
  FfPanel,
  FfSelect,
  FfStepper,
} from '@frankframework/ui-angular';
import type { SelectOption, Step } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

interface Detected {
  name: string;
  version: string;
  /** Versie staat al in de database. */
  exists: boolean;
}

interface Inspection {
  file: File;
  error?: string;
  detected: Detected[];
  manifestOnly?: boolean;
  checking: boolean;
}

type Phase = 'form' | 'uploading' | 'done' | 'failed';

/** Grootste bestand dat we in de browser openen om naam en versie te lezen. */
const INSPECT_LIMIT = 100 * 1024 * 1024;

@Component({
  selector: 'app-configuration-upload',
  imports: [
    ConfirmDialog,
    FfButton,
    FfCheckbox,
    FfCode,
    FfFileDropArea,
    FfFormField,
    FfPageBanner,
    FfPanel,
    FfSelect,
    FfStepper,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './configuration-upload.html',
  styleUrls: ['./configurations.css', './configuration-upload.css'],
})
export class ConfigurationUpload implements OnInit {
  private readonly configurations = inject(ConfigurationsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly permissions = inject(FrankApi).permissions;

  protected readonly accept = ACCEPTED_EXTENSIONS.join(',');
  protected readonly formatBytes = formatBytes;

  readonly datasources = signal<string[]>([]);
  readonly datasource = signal('');
  readonly datasourceError = signal('');
  readonly known = signal<ConfigurationInfo[]>([]);
  readonly inspection = signal<Inspection | null>(null);
  readonly multiple = signal(false);
  readonly activate = signal(true);
  readonly autoReload = signal(false);
  readonly attempted = signal(false);
  readonly phase = signal<Phase>('form');
  readonly outcomes = signal<UploadOutcome[]>([]);
  readonly failure = signal('');
  readonly confirming = signal<'upload' | { reload: string; load?: boolean } | null>(null);
  readonly reloadNotice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);
  readonly can = (permission: string) => this.permissions().has(permission);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // ff-file-drop-area heeft een verborgen <input type=file> zonder naam (knelpunt 28); geef hem die.
    afterEveryRender(() => {
      const input = this.host.nativeElement.querySelector('ff-file-drop-area input[type=file]');
      if (input && !input.hasAttribute('aria-label'))
        input.setAttribute('aria-label', 'Configuration file');
    });
  }
  readonly datasourceOptions = computed<SelectOption[]>(() =>
    this.datasources().map((name) => ({ value: name, label: name })),
  );
  readonly steps = computed<Step[]>(() => [
    { id: 'checked', label: 'Checked' },
    {
      id: 'saved',
      label: this.phase() === 'failed' ? 'Refused' : 'Saved',
      error: this.phase() === 'failed',
    },
    { id: 'loaded', label: 'Loaded' },
  ]);
  /** Stap waar de upload nu is; null als alles klaar is (ook geladen). */
  readonly currentStep = computed(() =>
    this.phase() === 'done' ? (this.reloadNotice()?.tone === 'success' ? null : 'loaded') : 'saved',
  );

  /** Conflict: zelfde naam en versie bestaan al en zonder startvlag weigert Frank dat. */
  readonly conflicts = computed(() =>
    this.activate() ? [] : (this.inspection()?.detected ?? []).filter((item) => item.exists),
  );
  readonly replaces = computed(() =>
    this.activate() ? (this.inspection()?.detected ?? []).filter((item) => item.exists) : [],
  );
  readonly blocking = computed(() => {
    const inspection = this.inspection();
    if (!inspection) return 'Choose a file to upload.';
    if (inspection.checking) return 'The file is still being checked.';
    if (inspection.error) return inspection.error;
    if (!this.datasource()) return 'Choose a datasource.';
    const conflict = this.conflicts()[0];
    if (conflict)
      return `Version ${conflict.version} of ${conflict.name} already exists. Increase configuration.version in BuildInfo.properties, or turn on “Active version” to replace this version.`;
    if (!this.multiple() && inspection.detected.length > 1)
      return `The archive contains ${inspection.detected.length} configurations. Turn on “Multiple configurations”.`;
    return '';
  });

  readonly dialog = computed<Confirmation | null>(() => {
    const confirming = this.confirming();
    const inspection = this.inspection();
    if (confirming === 'upload' && inspection) {
      const detected = inspection.detected.map((item) => `${item.name} ${item.version}`).join(', ');
      return {
        title: 'Upload configuration?',
        consequence: `Frank stores ${detected || 'the configuration from the archive'} in the configuration database.${
          this.activate()
            ? ' The new version becomes the active version; it only runs after a reload.'
            : ' The current active version stays unchanged.'
        }`,
        target: [
          {
            label: 'File',
            value: `${inspection.file.name} (${formatBytes(inspection.file.size)})`,
          },
          { label: 'Datasource', value: this.datasource() },
          ...(detected ? [{ label: 'Content', value: detected }] : []),
          {
            label: 'Options',
            value:
              [
                this.multiple() ? 'multiple configurations' : '',
                this.activate() ? 'active version' : '',
                this.autoReload() ? 'auto reload' : '',
              ]
                .filter(Boolean)
                .join(', ') || 'none',
          },
        ],
        warning: this.replaces().length
          ? `Version ${this.replaces()
              .map((item) => `${item.name} ${item.version}`)
              .join(', ')} already exists and is replaced by the content of this file.`
          : undefined,
        confirmLabel: 'Upload',
      };
    }
    if (confirming && typeof confirming === 'object')
      return confirming.load
        ? {
            title: 'Load configuration?',
            consequence: `Frank loads the new configuration “${confirming.reload}” with the active version from the database and starts its adapters.`,
            target: [
              { label: 'Configuration', value: confirming.reload },
              { label: 'Datasource', value: this.datasource() },
            ],
            warning: 'The adapters start processing messages as soon as they are started.',
            confirmLabel: 'Load',
          }
        : {
            title: 'Reload configuration?',
            consequence: `Frank stops the adapters of “${confirming.reload}” and loads the active version from the database.`,
            target: [{ label: 'Configuration', value: confirming.reload }],
            warning: 'The adapters of this configuration are briefly unavailable.',
            confirmLabel: 'Reload',
          };
    return null;
  });

  ngOnInit(): void {
    this.configurations
      .datasources()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (list) => {
          this.datasources.set(list);
          if (!this.datasource() && list.length) this.datasource.set(list[0]);
        },
        error: (error: HttpErrorResponse) =>
          this.datasourceError.set(failureText(error, 'Fetching datasources')),
      });
    this.configurations
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (rows) => this.known.set(rows), error: () => this.known.set([]) });
  }

  /** Gekozen of gesleept (ook wat `accept` weigert: `inspect` legt uit waarom het niet kan). */
  onFiles(files: readonly File[] | FileList | null | undefined): void {
    const file = files?.[0];
    if (file) void this.inspect(file);
  }

  removeFile(): void {
    this.inspection.set(null);
    this.attempted.set(false);
  }

  submit(): void {
    this.attempted.set(true);
    if (this.blocking()) return;
    this.confirming.set('upload');
  }

  confirm(): void {
    const confirming = this.confirming();
    this.confirming.set(null);
    if (confirming === 'upload') this.send();
    else if (confirming) this.reload(confirming.reload, !!confirming.load);
  }

  restart(): void {
    this.inspection.set(null);
    this.outcomes.set([]);
    this.failure.set('');
    this.reloadNotice.set(null);
    this.attempted.set(false);
    this.phase.set('form');
  }

  hasVersionsPage(name: string): boolean {
    const row = this.known().find((candidate) => candidate.name === name);
    return !!row && hasVersions(row) && this.can('getConfigurationDetailsByName');
  }

  isLoaded(name: string): boolean {
    return this.known().some((candidate) => candidate.name === name);
  }

  askReload(name: string, load = false): void {
    this.confirming.set({ reload: name, load });
  }

  private send(): void {
    const inspection = this.inspection();
    if (!inspection) return;
    this.phase.set('uploading');
    this.failure.set('');
    this.configurations
      .upload({
        datasource: this.datasource(),
        multipleConfigs: this.multiple(),
        activate: this.activate(),
        autoReload: this.autoReload(),
        file: inspection.file,
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (body) => {
          const outcomes = uploadOutcomes(body);
          this.outcomes.set(outcomes);
          this.phase.set(outcomes.length && outcomes.every((item) => item.ok) ? 'done' : 'failed');
          if (!outcomes.length) this.failure.set('Frank returned no result for this file.');
          this.configurations
            .list()
            .pipe(takeUntilDestroyed(this.destroy))
            .subscribe({ next: (rows) => this.known.set(rows) });
        },
        error: (error: HttpErrorResponse) => {
          const body = error.error as { error?: unknown } | null;
          const reason = typeof body?.error === 'string' ? body.error : '';
          this.failure.set(uploadFailure(error.status, reason, isDenied(error)));
          this.phase.set('failed');
        },
      });
  }

  private reload(name: string, load: boolean): void {
    this.reloadNotice.set(null);
    (load ? this.configurations.load(name) : this.configurations.reload(name))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () =>
          this.reloadNotice.set({
            tone: 'success',
            text: `Frank accepted ${load ? 'loading' : 'reloading'} “${name}”. Check the status in Manage Configurations.`,
          }),
        error: (error: HttpErrorResponse) =>
          this.reloadNotice.set({
            tone: 'danger',
            text: isDenied(error)
              ? `Frank refused ${load ? 'loading' : 'reloading'} for your role.`
              : failureText(error, load ? 'Loading' : 'Reloading'),
          }),
      });
  }

  /** Controleert type, inhoud, naam en versie vóórdat er iets wordt verzonden. */
  private async inspect(file: File): Promise<void> {
    this.attempted.set(false);
    this.inspection.set({ file, detected: [], checking: true });
    const basic = checkUpload(file, []);
    if (basic.error && !/BuildInfo/.test(basic.error)) {
      this.inspection.set({ file, detected: [], checking: false, error: basic.error });
      return;
    }
    if (file.size > INSPECT_LIMIT) {
      this.inspection.set({ file, detected: [], checking: false, manifestOnly: true });
      return;
    }
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      const entries = zipEntries(data);
      const check = checkUpload(file, entries);
      if (check.error || !entries) {
        this.finish(file, { file, detected: [], checking: false, error: check.error });
        return;
      }
      const found: Array<{ name: string; version: string }> = [];
      for (const entry of entries.filter((item) =>
        /(^|\/)BuildInfo\.properties$/i.test(item.name),
      )) {
        const parsed = parseBuildInfo(await zipText(data, entry).catch(() => ''));
        if (parsed) found.push(parsed);
      }
      if (!found.length && !check.manifestOnly) {
        this.finish(file, {
          file,
          detected: [],
          checking: false,
          error:
            'BuildInfo.properties lacks configuration.name or configuration.version. Frank cannot determine the version.',
        });
        return;
      }
      const detected = await Promise.all(found.map((item) => this.exists(item)));
      this.finish(file, { file, detected, checking: false, manifestOnly: check.manifestOnly });
    } catch {
      this.finish(file, {
        file,
        detected: [],
        checking: false,
        error: 'The file could not be read.',
      });
    }
  }

  /** Alleen toepassen als de gebruiker intussen geen ander bestand koos. */
  private finish(file: File, result: Inspection): void {
    if (this.inspection()?.file === file) this.inspection.set(result);
  }

  private async exists(item: { name: string; version: string }): Promise<Detected> {
    const row = this.known().find((candidate) => candidate.name === item.name);
    if (!row || !hasVersions(row) || !this.can('getConfigurationDetailsByName'))
      return { ...item, exists: false };
    try {
      const versions = await firstValueFrom(this.configurations.versions(item.name));
      return { ...item, exists: versions.some((version) => version.version === item.version) };
    } catch {
      return { ...item, exists: false };
    }
  }
}
