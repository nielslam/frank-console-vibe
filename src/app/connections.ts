import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FrankApi } from './frank-api';
import { LoggingApi } from './logging-api';
import { Connection, filterConnections } from './logging';
import { failureText } from './message-store-api';
import {
  FfButton,
  FfCode,
  FfEmptyState,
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
  SelectOption,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/**
 * `/connections` (Connection Overview): inkomende en uitgaande verbindingen per adapter.
 * Filters `q`, `direction` en `domain` staan in de URL; adapters linken terug naar Status.
 */
@Component({
  selector: 'app-connections',
  imports: [
    FfButton,
    FfCode,
    FfEmptyState,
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
    Icon,
    PageHeader,
    RouterLink,
  ],
  templateUrl: './connections.html',
  styleUrl: './logging.css',
})
export class Connections implements OnInit {
  private readonly logging = inject(LoggingApi);
  private readonly frank = inject(FrankApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly rows = signal<Connection[] | null>(null);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly query = signal('');
  readonly direction = signal('');
  readonly domain = signal('');
  /** Adapternaam → configuratie, alleen als de rol adapterstatus mag lezen. */
  readonly owners = signal<Map<string, string[]>>(new Map());

  readonly domains = computed(() =>
    [...new Set((this.rows() ?? []).map((row) => row.domain))].sort((a, b) => a.localeCompare(b)),
  );
  readonly directions = computed(() =>
    [...new Set((this.rows() ?? []).map((row) => row.direction))].sort(),
  );
  readonly directionOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'All directions' },
    ...this.directions().map((value) => ({ value, label: this.directionLabel(value) })),
  ]);
  readonly domainOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'All domains' },
    ...this.domains().map((value) => ({ value, label: value })),
  ]);
  readonly visible = computed(() =>
    filterConnections(this.rows() ?? [], this.query(), this.direction(), this.domain()),
  );

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.query.set(params.get('q') ?? '');
      this.direction.set(params.get('direction') ?? '');
      this.domain.set(params.get('domain') ?? '');
    });
    if (this.frank.permissions().has('getAdapters'))
      this.logging
        .adapterNames()
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (adapters) => {
            const owners = new Map<string, string[]>();
            for (const adapter of adapters)
              owners.set(adapter.name, [
                ...(owners.get(adapter.name) ?? []),
                adapter.configuration,
              ]);
            this.owners.set(owners);
          },
          error: () => this.owners.set(new Map()),
        });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.logging
      .connections()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (rows) => {
          this.rows.set(rows);
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(failureText(error, 'Fetching connections'));
        },
      });
  }

  /** Alleen een directe link als de adapternaam in precies één configuratie voorkomt. */
  statusLink(adapter: string): Record<string, string> | null {
    const configurations = this.owners().get(adapter) ?? [];
    return configurations.length === 1 ? { configuration: configurations[0], adapter } : null;
  }

  directionLabel(direction: string): string {
    return (
      ({ Inbound: 'Inbound', Outbound: 'Outbound' } as Record<string, string>)[direction] ??
      direction
    );
  }

  set(name: 'q' | 'direction' | 'domain', value: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [name]: value || null },
      queryParamsHandling: 'merge',
      replaceUrl: name === 'q',
    });
  }

  clear(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }
}
