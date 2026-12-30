import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ConfirmDialog, Confirmation } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { LoggingApi } from './logging-api';
import { LEVELS, LogDefinitions, LogSettings, lengthText, settingsChanges } from './logging';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfCard,
  FfCheckbox,
  FfCode,
  FfFormField,
  FfPageBanner,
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
  SelectOption,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

type Pending =
  | { kind: 'settings'; settings: LogSettings }
  | { kind: 'logger'; logger: string; from: string; level: string; definition: boolean }
  | { kind: 'reconfigure' };

/**
 * `/logging/settings`: globale loginstellingen, logdefinities en frameworkloggers.
 * Lezen met `getLogConfiguration` of `getLogDefinitions` (zoals de bestaande console),
 * wijzigen met `updateLogConfiguration` en `updateLogDefinition`, altijd na bevestiging.
 */
@Component({
  selector: 'app-log-settings',
  imports: [
    ConfirmDialog,
    FfButton,
    FfCard,
    FfCheckbox,
    FfCode,
    FfFormField,
    FfPageBanner,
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
  ],
  templateUrl: './log-settings.html',
  styleUrl: './logging.css',
})
export class LogSettingsPage implements OnInit {
  private readonly logging = inject(LoggingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  protected readonly lengthText = lengthText;
  readonly settings = signal<LogSettings | null>(null);
  readonly form = signal<LogSettings | null>(null);
  readonly definitions = signal<LogDefinitions | null>(null);
  readonly settingsError = signal('');
  readonly definitionsError = signal('');
  readonly notice = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);
  readonly busy = signal(false);
  readonly pending = signal<Pending | null>(null);
  readonly query = signal('');
  readonly can = (name: string) => this.frank.permissions().has(name);

  readonly levels = computed(() => this.settings()?.errorLevels ?? [...LEVELS]);
  readonly levelOptions = computed<SelectOption[]>(() =>
    this.levels().map((level) => ({ value: level, label: level })),
  );
  /** Instellingen alleen-lezen: geen recht of een wijziging loopt nog. */
  readonly readOnly = computed(() => !this.can('updateLogConfiguration') || this.busy());
  readonly changes = computed(() => {
    const before = this.settings();
    const after = this.form();
    return before && after ? settingsChanges(before, after) : [];
  });
  readonly lengthInvalid = computed(() => {
    const value = this.form()?.maxMessageLength;
    return value === undefined || !Number.isInteger(value) || value < -1;
  });
  readonly loggers = computed(() => {
    const needle = this.query().trim().toLocaleLowerCase();
    return Object.entries(this.definitions()?.loggers ?? {})
      .map(([name, level]) => ({ name, level }))
      .filter((logger) => !needle || logger.name.toLocaleLowerCase().includes(needle));
  });
  readonly definitionRows = computed(() => {
    const needle = this.query().trim().toLocaleLowerCase();
    return (this.definitions()?.definitions ?? []).filter(
      (definition) => !needle || definition.name.toLocaleLowerCase().includes(needle),
    );
  });

  readonly confirmation = computed<Confirmation | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    if (pending.kind === 'settings') {
      const rows = settingsChanges(this.settings()!, pending.settings);
      return {
        title: 'Change log settings',
        consequence:
          'The change applies immediately to the whole instance, until a restart or reconfiguration. Frank records the change in the security log.',
        target: rows.map((row) => ({ label: row.label, value: `${row.from} → ${row.to}` })),
        warning: rows.some((row) => row.label === 'Root log level' && /TRACE|DEBUG/.test(row.to))
          ? 'A low level such as DEBUG or TRACE can produce many log lines and sensitive data.'
          : undefined,
        confirmLabel: 'Change',
      };
    }
    if (pending.kind === 'logger')
      return {
        title: pending.definition ? 'Change log definition' : 'Change logger log level',
        consequence: pending.definition
          ? 'The level applies immediately to this log definition.'
          : 'Frank creates a new log definition for this package; it takes precedence over the root log level. Reconfiguring removes the definition again.',
        target: [
          { label: 'Logger', value: pending.logger },
          { label: 'Level', value: `${pending.from} → ${pending.level}` },
        ],
        warning: /TRACE|DEBUG/.test(pending.level)
          ? 'DEBUG and TRACE can produce many log lines and sensitive data.'
          : undefined,
        confirmLabel: 'Change level',
      };
    return {
      title: 'Reconfigure Log4j2',
      consequence:
        'Frank reloads the log configuration. Log definitions added or changed via the console disappear.',
      target: [{ label: 'Instance', value: 'All loggers' }],
      warning: 'Manually changed levels are lost.',
      confirmLabel: 'Reconfigure',
      danger: true,
    };
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((params) => this.query.set(params.get('q') ?? ''));
    this.loadSettings();
    this.loadDefinitions();
  }

  loadSettings(): void {
    if (!this.can('getLogConfiguration')) return;
    this.logging
      .settings()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (settings) => {
          this.settings.set(settings);
          this.form.set({ ...settings });
          this.settingsError.set('');
        },
        error: (error: HttpErrorResponse) =>
          this.settingsError.set(failureText(error, 'Fetching log settings')),
      });
  }

  loadDefinitions(): void {
    if (!this.can('getLogDefinitions')) return;
    this.logging
      .definitions()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (definitions) => {
          this.definitions.set(definitions);
          this.definitionsError.set('');
        },
        error: (error: HttpErrorResponse) =>
          this.definitionsError.set(failureText(error, 'Fetching log definitions')),
      });
  }

  patch(change: Partial<LogSettings>): void {
    const form = this.form();
    if (form) this.form.set({ ...form, ...change });
  }

  reset(): void {
    const settings = this.settings();
    if (settings) this.form.set({ ...settings });
  }

  search(value: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: value || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  askSettings(): void {
    const form = this.form();
    if (form && this.changes().length && !this.lengthInvalid())
      this.pending.set({ kind: 'settings', settings: { ...form } });
  }

  askLogger(
    logger: string,
    from: string,
    level: string | null,
    definition: boolean,
    select: FfSelect,
  ): void {
    // De keuzelijst toont het serverniveau tot de wijziging is bevestigd en gelukt.
    select.value.set(from);
    if (level && level !== from)
      this.pending.set({ kind: 'logger', logger, from, level, definition });
  }

  askReconfigure(): void {
    this.pending.set({ kind: 'reconfigure' });
  }

  confirm(): void {
    const pending = this.pending();
    if (!pending) return;
    this.pending.set(null);
    const [request, done, what]: [Observable<unknown>, string, string] =
      pending.kind === 'settings'
        ? [
            this.logging.updateSettings(pending.settings),
            'Log settings updated.',
            'Changing log settings',
          ]
        : pending.kind === 'logger'
          ? [
              this.logging.setLoggerLevel(pending.logger, pending.level),
              `Logger ${pending.logger} is now set to ${pending.level}.`,
              'Changing the log level',
            ]
          : [this.logging.reconfigure(), 'Log definitions reloaded.', 'Reconfiguring'];
    this.busy.set(true);
    this.notice.set(null);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.busy.set(false);
        this.notice.set({ tone: 'success', text: done });
        this.loadSettings();
        this.loadDefinitions();
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.notice.set({ tone: 'danger', text: failureText(error, what) });
      },
    });
  }
}
