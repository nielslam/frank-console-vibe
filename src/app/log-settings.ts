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
import { Icon } from './wearefrank/icon';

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
  imports: [ConfirmDialog, Icon, RouterLink],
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
        title: 'Loginstellingen wijzigen',
        consequence:
          'De wijziging geldt direct voor de hele instantie, tot een herstart of herconfiguratie. Frank legt de wijziging vast in het securitylog.',
        target: rows.map((row) => ({ label: row.label, value: `${row.from} → ${row.to}` })),
        warning: rows.some((row) => row.label === 'Root-logniveau' && /TRACE|DEBUG/.test(row.to))
          ? 'Een laag niveau als DEBUG of TRACE kan veel logregels en gevoelige gegevens opleveren.'
          : undefined,
        confirmLabel: 'Wijzigen',
      };
    }
    if (pending.kind === 'logger')
      return {
        title: pending.definition ? 'Logdefinitie wijzigen' : 'Logniveau van logger wijzigen',
        consequence: pending.definition
          ? 'Het niveau geldt direct voor deze logdefinitie.'
          : 'Frank maakt een nieuwe logdefinitie voor dit pakket; die gaat voor het root-logniveau. Herconfigureren verwijdert de definitie weer.',
        target: [
          { label: 'Logger', value: pending.logger },
          { label: 'Niveau', value: `${pending.from} → ${pending.level}` },
        ],
        warning: /TRACE|DEBUG/.test(pending.level)
          ? 'DEBUG en TRACE kunnen veel logregels en gevoelige gegevens opleveren.'
          : undefined,
        confirmLabel: 'Niveau wijzigen',
      };
    return {
      title: 'Log4j2 herconfigureren',
      consequence:
        'Frank laadt de logconfiguratie opnieuw. Logdefinities die via de console zijn toegevoegd of gewijzigd verdwijnen.',
      target: [{ label: 'Instantie', value: 'Alle loggers' }],
      warning: 'Handmatig gewijzigde niveaus gaan verloren.',
      confirmLabel: 'Herconfigureren',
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
          this.settingsError.set(failureText(error, 'Loginstellingen ophalen')),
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
          this.definitionsError.set(failureText(error, 'Logdefinities ophalen')),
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
    level: string,
    definition: boolean,
    select: HTMLSelectElement,
  ): void {
    // De keuzelijst toont het serverniveau tot de wijziging is bevestigd en gelukt.
    select.value = from;
    if (level !== from) this.pending.set({ kind: 'logger', logger, from, level, definition });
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
            'Loginstellingen bijgewerkt.',
            'Loginstellingen wijzigen',
          ]
        : pending.kind === 'logger'
          ? [
              this.logging.setLoggerLevel(pending.logger, pending.level),
              `Logger ${pending.logger} staat nu op ${pending.level}.`,
              'Logniveau wijzigen',
            ]
          : [this.logging.reconfigure(), 'Logdefinities opnieuw geladen.', 'Herconfigureren'];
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
