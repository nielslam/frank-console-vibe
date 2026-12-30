import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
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
import { Icon } from './wearefrank/icon';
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
  imports: [ConfirmDialog, Icon, RouterLink, StatusChip],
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
  readonly over = signal(false);
  readonly attempted = signal(false);
  readonly phase = signal<Phase>('form');
  readonly outcomes = signal<UploadOutcome[]>([]);
  readonly failure = signal('');
  readonly confirming = signal<'upload' | { reload: string; load?: boolean } | null>(null);
  readonly reloadNotice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);
  readonly can = (permission: string) => this.permissions().has(permission);

  /** Conflict: zelfde naam en versie bestaan al en zonder startvlag weigert Frank dat. */
  readonly conflicts = computed(() =>
    this.activate() ? [] : (this.inspection()?.detected ?? []).filter((item) => item.exists),
  );
  readonly replaces = computed(() =>
    this.activate() ? (this.inspection()?.detected ?? []).filter((item) => item.exists) : [],
  );
  readonly blocking = computed(() => {
    const inspection = this.inspection();
    if (!inspection) return 'Kies een bestand om te uploaden.';
    if (inspection.checking) return 'Het bestand wordt nog gecontroleerd.';
    if (inspection.error) return inspection.error;
    if (!this.datasource()) return 'Kies een datasource.';
    const conflict = this.conflicts()[0];
    if (conflict)
      return `Versie ${conflict.version} van ${conflict.name} bestaat al. Verhoog configuration.version in BuildInfo.properties, of zet “Startversie” aan om deze versie te vervangen.`;
    if (!this.multiple() && inspection.detected.length > 1)
      return `Het archief bevat ${inspection.detected.length} configuraties. Zet “Meerdere configuraties” aan.`;
    return '';
  });

  readonly dialog = computed<Confirmation | null>(() => {
    const confirming = this.confirming();
    const inspection = this.inspection();
    if (confirming === 'upload' && inspection) {
      const detected = inspection.detected.map((item) => `${item.name} ${item.version}`).join(', ');
      return {
        title: 'Configuratie uploaden?',
        consequence: `Frank slaat ${detected || 'de configuratie uit het archief'} op in de configuratiedatabase.${
          this.activate()
            ? ' De nieuwe versie wordt de startversie; ze draait pas na herladen.'
            : ' De huidige startversie blijft ongewijzigd.'
        }`,
        target: [
          {
            label: 'Bestand',
            value: `${inspection.file.name} (${formatBytes(inspection.file.size)})`,
          },
          { label: 'Datasource', value: this.datasource() },
          ...(detected ? [{ label: 'Inhoud', value: detected }] : []),
          {
            label: 'Opties',
            value:
              [
                this.multiple() ? 'meerdere configuraties' : '',
                this.activate() ? 'startversie' : '',
                this.autoReload() ? 'automatisch herladen' : '',
              ]
                .filter(Boolean)
                .join(', ') || 'geen',
          },
        ],
        warning: this.replaces().length
          ? `Versie ${this.replaces()
              .map((item) => `${item.name} ${item.version}`)
              .join(', ')} bestaat al en wordt vervangen door de inhoud van dit bestand.`
          : undefined,
        confirmLabel: 'Uploaden',
      };
    }
    if (confirming && typeof confirming === 'object')
      return confirming.load
        ? {
            title: 'Configuratie laden?',
            consequence: `Frank laadt de nieuwe configuratie “${confirming.reload}” met de startversie uit de database en start haar adapters.`,
            target: [
              { label: 'Configuratie', value: confirming.reload },
              { label: 'Datasource', value: this.datasource() },
            ],
            warning: 'De adapters gaan direct berichten verwerken zodra ze gestart zijn.',
            confirmLabel: 'Laden',
          }
        : {
            title: 'Configuratie herladen?',
            consequence: `Frank stopt de adapters van “${confirming.reload}” en laadt de startversie uit de database.`,
            target: [{ label: 'Configuratie', value: confirming.reload }],
            warning: 'De adapters van deze configuratie zijn kort niet beschikbaar.',
            confirmLabel: 'Herladen',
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
          this.datasourceError.set(failureText(error, 'Datasources ophalen')),
      });
    this.configurations
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (rows) => this.known.set(rows), error: () => this.known.set([]) });
  }

  onFiles(files: FileList | null | undefined): void {
    const file = files?.[0];
    if (file) void this.inspect(file);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.over.set(false);
    this.onFiles(event.dataTransfer?.files);
  }

  removeFile(input: HTMLInputElement): void {
    input.value = '';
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

  restart(input?: HTMLInputElement): void {
    if (input) input.value = '';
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
          if (!outcomes.length)
            this.failure.set('Frank gaf geen resultaat terug voor dit bestand.');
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
            text: `Frank heeft het ${load ? 'laden' : 'herladen'} van “${name}” geaccepteerd. Controleer de status in het configuratieoverzicht.`,
          }),
        error: (error: HttpErrorResponse) =>
          this.reloadNotice.set({
            tone: 'danger',
            text: isDenied(error)
              ? `Frank heeft het ${load ? 'laden' : 'herladen'} geweigerd voor jouw rol.`
              : failureText(error, load ? 'Laden' : 'Herladen'),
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
            'BuildInfo.properties mist configuration.name of configuration.version. Frank kan de versie niet bepalen.',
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
        error: 'Het bestand kon niet worden gelezen.',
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
