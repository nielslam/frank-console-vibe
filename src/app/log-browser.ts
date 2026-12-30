import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, combineLatest, interval } from 'rxjs';
import { FrankApi } from './frank-api';
import { LoggingApi } from './logging-api';
import {
  LogDirectory,
  LogEntry,
  STALE_AFTER_MS,
  SortKey,
  filterEntries,
  pathCrumbs,
  sortEntries,
} from './logging';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

const SORTS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'name', label: 'Naam (A–Z)' },
  { value: '-lastModified', label: 'Nieuwste eerst' },
  { value: 'lastModified', label: 'Oudste eerst' },
  { value: '-size', label: 'Grootste eerst' },
];

/**
 * `/logging` en `/logging/:directory`: map- en bestandsnavigatie met horizontale werkbalk.
 * Zoekterm (`q`), serverpatroon (`wildcard`) en sortering (`sort`) staan in de URL.
 * Legacy `?directory=…&file=…` gaat naar de padsegmenten, net als in 10.3.0.
 */
@Component({
  selector: 'app-log-browser',
  imports: [DatePipe, Icon, RouterLink, StatusChip],
  templateUrl: './log-browser.html',
  styleUrl: './logging.css',
})
export class LogBrowser implements OnInit {
  private readonly logging = inject(LoggingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private request?: Subscription;
  /** Bestandsnaam uit het fragment: na “Terug naar map” springt de lijst daarheen. */
  private returnTo = '';

  protected readonly sorts = SORTS;
  readonly directoryParam = signal('');
  readonly query = signal('');
  readonly wildcard = signal('');
  readonly sort = signal('name');
  readonly data = signal<LogDirectory | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly fetchedAt = signal<number | null>(null);
  readonly now = signal(Date.now());
  readonly copied = signal('');
  readonly can = (name: string) => this.frank.permissions().has(name);

  readonly crumbs = computed(() => pathCrumbs(this.data()?.directory ?? ''));
  readonly visible = computed(() => {
    const data = this.data();
    if (!data) return [];
    const sort = this.sort();
    const descending = sort.startsWith('-');
    const key = (descending ? sort.slice(1) : sort) as SortKey;
    return sortEntries(filterEntries(data.list, this.query()), key, descending);
  });
  readonly matches = computed(() => this.visible().filter((entry) => entry.name !== '..'));
  readonly fileCount = computed(
    () => (this.data()?.list ?? []).filter((entry) => entry.name !== '..').length,
  );
  /** Frank begrenst de lijst (`log.viewer.maxitems`); `count` is het werkelijke aantal. */
  readonly truncated = computed(() => {
    const data = this.data();
    return data && data.count > this.fileCount() ? data.count : 0;
  });
  readonly stale = computed(() => {
    const at = this.fetchedAt();
    return !!at && (!!this.error() || this.now() - at > STALE_AFTER_MS);
  });
  /** Runtime-informatie naast de logbestanden; Loginstellingen staat al in de kop. */
  readonly related = computed(() =>
    [
      {
        path: '/environment-variables',
        label: 'Omgevingsvariabelen',
        permission: 'getEnvironmentVariables',
      },
      { path: '/connections', label: 'Verbindingen', permission: 'getConnections' },
    ].filter((link) => this.can(link.permission)),
  );

  ngOnInit(): void {
    interval(15_000)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(() => this.now.set(Date.now()));
    this.route.fragment
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((fragment) => (this.returnTo = fragment ?? ''));
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe(([params, query]) => {
        const legacy = query.get('directory');
        if (legacy) {
          const file = query.get('file');
          void this.router.navigate(file ? ['/logging', legacy, file] : ['/logging', legacy], {
            replaceUrl: true,
          });
          return;
        }
        this.query.set(query.get('q') ?? '');
        this.sort.set(
          SORTS.some((sort) => sort.value === query.get('sort')) ? query.get('sort')! : 'name',
        );
        const directory = params.get('directory') ?? '';
        const wildcard = query.get('wildcard') ?? '';
        if (directory !== this.directoryParam() || wildcard !== this.wildcard() || !this.data()) {
          if (directory !== this.directoryParam()) this.data.set(null);
          this.directoryParam.set(directory);
          this.wildcard.set(wildcard);
          this.load();
        }
      });
  }

  load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.request = this.logging
      .directory(this.directoryParam(), this.wildcard())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.fetchedAt.set(Date.now());
          this.now.set(Date.now());
          this.loading.set(false);
          if (this.returnTo) {
            const name = this.returnTo;
            setTimeout(() =>
              document
                .querySelector<HTMLElement>(`[data-file-name="${CSS.escape(name)}"] a`)
                ?.focus(),
            );
          }
        },
        // Een eerder resultaat blijft staan, gemarkeerd als verouderd.
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(failureText(error, 'Logmap ophalen'));
        },
      });
  }

  search(value: string): void {
    this.navigate({ q: value || null }, true);
  }

  setSort(value: string): void {
    this.navigate({ sort: value === 'name' ? null : value });
  }

  /** Server-side zoeken met een bestandspatroon, voor mappen boven de itemgrens. */
  searchOnServer(): void {
    const term = this.query().trim();
    this.navigate({ wildcard: term ? (/[*?]/.test(term) ? term : `*${term}*`) : null, q: null });
  }

  clearWildcard(): void {
    this.navigate({ wildcard: null });
  }

  entryLink(entry: LogEntry): string[] {
    return entry.type === 'directory'
      ? ['/logging', entry.path]
      : ['/logging', this.data()?.directory ?? '', entry.name];
  }

  popout(entry: LogEntry): void {
    window.open(this.logging.fileUrl(entry.path, 'text/plain'), '_blank', 'noopener');
  }

  downloadUrl(entry: LogEntry): string {
    return this.logging.fileUrl(entry.path, 'application/octet-stream');
  }

  async copyPath(path: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(path.trim());
      this.copied.set('Pad gekopieerd naar het klembord.');
    } catch {
      this.copied.set('Kopiëren is niet gelukt; selecteer het pad handmatig.');
    }
  }

  ageText(): string {
    const at = this.fetchedAt();
    if (!at) return '';
    const minutes = Math.floor((this.now() - at) / 60_000);
    return minutes < 1 ? 'zojuist' : `${minutes} min geleden`;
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
