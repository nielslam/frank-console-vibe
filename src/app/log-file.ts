import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, combineLatest, interval } from 'rxjs';
import { FrankApi } from './frank-api';
import { LoggingApi } from './logging-api';
import {
  DEFAULT_TAIL,
  LEVEL_FILTERS,
  MAX_BYTES,
  STALE_AFTER_MS,
  TAIL_SIZES,
  baseName,
  formatBytes,
  joinPath,
  mentions,
  viewLines,
} from './logging';
import {
  TimeWindow,
  widerWindow,
  windowFromParams,
  windowLabel,
  windowParams,
} from './investigate';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfEmptyState,
  FfPageBanner,
  FfPanel,
  FfSearch,
  FfSelect,
  FfSkeleton,
  FfTextInput,
  SelectOption,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

/** Zo vaak werkt de weergave bij tijdens het streamen; vaker maakt grote bestanden traag. */
const PROGRESS_THROTTLE_MS = 400;

/**
 * `/logging/:directory/:file`: gericht lezen van één logbestand.
 * Zoekterm (`q`), niveau (`level`), aantal laatste regels (`tail`) en gemarkeerde regel (`line`)
 * staan in de URL. Grote bestanden worden begrensd opgehaald en afbreken is zichtbaar.
 */
@Component({
  selector: 'app-log-file',
  imports: [
    DatePipe,
    FfButton,
    FfEmptyState,
    FfPageBanner,
    FfPanel,
    FfSearch,
    FfSelect,
    FfSkeleton,
    FfTextInput,
    Icon,
    PageHeader,
    RouterLink,
    StatusChip,
  ],
  templateUrl: './log-file.html',
  styleUrl: './logging.css',
})
export class LogFile implements OnInit {
  private readonly logging = inject(LoggingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;
  private lastPaint = 0;

  protected readonly levelOptions: SelectOption[] = [...LEVEL_FILTERS];
  protected readonly tailOptions: SelectOption[] = TAIL_SIZES.map((size) => ({
    value: String(size),
    label: `Last ${size} lines`,
  }));
  protected readonly defaultTail = DEFAULT_TAIL;
  protected readonly formatBytes = formatBytes;
  protected readonly limit = MAX_BYTES;

  readonly directory = signal('');
  readonly file = signal('');
  readonly query = signal('');
  readonly level = signal('');
  readonly tail = signal<number>(DEFAULT_TAIL);
  readonly selectedLine = signal(0);
  /** Tijdvenster uit `?around=&window=` (Investigate): alleen regels binnen het venster. */
  readonly window = signal<TimeWindow | null>(null);
  protected readonly windowLabel = windowLabel;
  readonly wider = computed(() => {
    const window = this.window();
    return window ? widerWindow(window) : null;
  });

  readonly text = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(0);
  readonly total = signal<number | undefined>(undefined);
  /** Download gestopt bij de bytegrens: alleen het begin van het bestand is geladen. */
  readonly aborted = signal(false);
  /** Gebruiker koos “toch volledig laden” voor dit bestand. */
  readonly full = signal(false);
  readonly error = signal('');
  readonly fetchedAt = signal<number | null>(null);
  readonly lastModified = signal<string | null>(null);
  readonly now = signal(Date.now());
  readonly copied = signal('');
  readonly known = signal<Array<{ configuration: string; name: string }>>([]);

  readonly path = computed(() => joinPath(this.directory(), this.file()));
  readonly name = computed(() => baseName(this.file()));
  readonly view = computed(() =>
    viewLines(
      this.text() ?? '',
      this.query(),
      this.level(),
      this.tail(),
      this.selectedLine(),
      this.window(),
    ),
  );
  readonly filtered = computed(() => !!this.query().trim() || !!this.level() || !!this.window());
  readonly hidden = computed(() => this.view().before + this.view().after);
  readonly nextTail = computed(() => TAIL_SIZES.find((size) => size > this.tail()));
  readonly stale = computed(() => {
    const at = this.fetchedAt();
    return !!at && (!!this.error() || this.now() - at > STALE_AFTER_MS);
  });
  readonly selectedVisible = computed(
    () =>
      !this.selectedLine() || this.view().lines.some((line) => line.number === this.selectedLine()),
  );
  /** Adapters en configuraties die in de getoonde regels voorkomen, met een link terug naar Status. */
  readonly related = computed(() => {
    const known = this.known();
    if (!known.length) return { adapters: [], configurations: [] };
    const lines = this.view().lines;
    const adapterNames = mentions(lines, [...new Set(known.map((adapter) => adapter.name))]);
    const configurationNames = mentions(lines, [
      ...new Set(known.map((adapter) => adapter.configuration).filter(Boolean)),
    ]);
    return {
      adapters: known.filter((adapter) => adapterNames.includes(adapter.name)).slice(0, 12),
      configurations: configurationNames.slice(0, 8),
    };
  });
  readonly can = (name: string) => this.frank.permissions().has(name);

  ngOnInit(): void {
    interval(15_000)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(() => this.now.set(Date.now()));
    if (this.can('getAdapters'))
      this.logging
        .adapterNames()
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({ next: (names) => this.known.set(names), error: () => this.known.set([]) });
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(([params, query]) => {
        this.query.set(query.get('q') ?? '');
        this.level.set(
          LEVEL_FILTERS.some((option) => option.value === query.get('level'))
            ? query.get('level')!
            : '',
        );
        const tail = Number(query.get('tail'));
        this.tail.set((TAIL_SIZES as readonly number[]).includes(tail) ? tail : DEFAULT_TAIL);
        this.selectedLine.set(Math.max(0, Number(query.get('line')) || 0));
        this.window.set(windowFromParams(query.get('around'), query.get('window')));
        const directory = params.get('directory') ?? '';
        const file = params.get('file') ?? '';
        if (directory !== this.directory() || file !== this.file()) {
          this.directory.set(directory);
          this.file.set(file);
          this.full.set(false);
          this.text.set(null);
          this.load();
        }
      });
  }

  load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.aborted.set(false);
    this.loaded.set(0);
    this.total.set(undefined);
    const previous = this.text();
    this.request = this.logging
      .fileText(this.path())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (chunk) => {
          if (chunk.kind === 'progress') {
            this.loaded.set(chunk.loaded);
            this.total.set(chunk.total);
            if (!this.full() && chunk.loaded > MAX_BYTES) {
              // Afbreken stopt de XHR; het begin van het bestand blijft leesbaar.
              this.request?.unsubscribe();
              this.finish(chunk.text, null);
              this.aborted.set(true);
              return;
            }
            // Tijdens het streamen alleen tonen als er nog niets stond (geen flikkering bij vernieuwen).
            const now = Date.now();
            if (previous === null && now - this.lastPaint > PROGRESS_THROTTLE_MS) {
              this.lastPaint = now;
              this.text.set(chunk.text);
            }
            return;
          }
          this.finish(chunk.text, chunk.lastModified);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(this.describe(error));
        },
      });
  }

  loadFully(): void {
    this.full.set(true);
    this.load();
  }

  search(value: string): void {
    this.navigate({ q: value || null }, true);
  }

  setLevel(value: string): void {
    this.navigate({ level: value || null });
  }

  setTail(value: number): void {
    this.navigate({ tail: value === DEFAULT_TAIL ? null : String(value) });
  }

  select(line: number): void {
    this.navigate({ line: line === this.selectedLine() ? null : String(line) }, true);
  }

  clearFilters(): void {
    this.navigate({ q: null, level: null, ...windowParams(null) });
  }

  widen(window: TimeWindow): void {
    this.navigate(windowParams(window));
  }

  clearWindow(): void {
    this.navigate(windowParams(null));
  }

  popout(): void {
    window.open(this.logging.fileUrl(this.path(), 'text/plain'), '_blank', 'noopener');
  }

  downloadUrl(): string {
    return this.logging.fileUrl(this.path(), 'application/octet-stream');
  }

  async copy(value: string, what: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value.trim());
      this.copied.set(`${what} copied to the clipboard.`);
    } catch {
      this.copied.set('Copying failed; select the text manually.');
    }
  }

  goToLine(value: string): void {
    const line = Math.floor(Number(value));
    if (line > 0) this.navigate({ line: String(line), q: null, level: null }, true);
    setTimeout(() =>
      document.getElementById('log-line-' + line)?.scrollIntoView({ block: 'center' }),
    );
  }

  ageText(): string {
    const at = this.fetchedAt();
    if (!at) return '';
    const minutes = Math.floor((this.now() - at) / 60_000);
    return minutes < 1 ? 'just now' : `${minutes} min ago`;
  }

  private finish(text: string, lastModified: string | null): void {
    this.text.set(text);
    this.lastModified.set(lastModified);
    this.loaded.set(Math.max(this.loaded(), text.length));
    this.loading.set(false);
    this.fetchedAt.set(Date.now());
    this.now.set(Date.now());
    const line = this.selectedLine();
    if (line)
      setTimeout(() =>
        document.getElementById('log-line-' + line)?.scrollIntoView({ block: 'center' }),
      );
    else
      setTimeout(() => {
        const box = document.querySelector('.log-lines');
        if (box) box.scrollTop = box.scrollHeight;
      });
  }

  /** De bestandsviewer geeft fouten als tekst of JSON; begrensd tonen. */
  private describe(error: HttpErrorResponse): string {
    if (typeof error.error === 'string') {
      try {
        const parsed = JSON.parse(error.error) as { error?: string };
        return failureText(
          new HttpErrorResponse({
            error: parsed,
            status: error.status,
            statusText: error.statusText,
          }),
          'Fetching the log file',
        );
      } catch {
        // Geen JSON: val terug op de generieke melding.
      }
    }
    return failureText(error, 'Fetching the log file');
  }

  private navigate(params: Record<string, string | null>, replaceUrl = false): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: params,
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }
}
