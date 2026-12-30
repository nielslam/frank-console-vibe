import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LoggingApi } from './logging-api';
import { EnvironmentData, toProperties } from './logging';
import { failureText } from './message-store-api';
import { NgTemplateOutlet } from '@angular/common';
import {
  FfButton,
  FfCode,
  FfPageBanner,
  FfSearch,
  FfSkeleton,
  FfTab,
  FfTabList,
  FfTabPanel,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
  FfTabs,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

const GLOBAL = 'Global';

/**
 * `/environment-variables`: alleen-lezen. Application constants per configuratie, procesomgeving
 * en systeemproperties. Frank maskeert `properties.hide` op de server; de console toont wat de
 * server stuurt en neemt geen waarde op in zoeken of de URL (alleen de zoekterm zelf).
 */
@Component({
  selector: 'app-environment-variables',
  imports: [
    FfButton,
    FfCode,
    FfPageBanner,
    FfSearch,
    FfSkeleton,
    FfTab,
    FfTabList,
    FfTabPanel,
    FfTable,
    FfTableCell,
    FfTableContainer,
    FfTableHeaderCell,
    FfTableHeaderRow,
    FfTableRow,
    FfTabs,
    Icon,
    NgTemplateOutlet,
    PageHeader,
    RouterLink,
  ],
  templateUrl: './environment-variables.html',
  styleUrl: './logging.css',
})
export class EnvironmentVariables implements OnInit {
  private readonly logging = inject(LoggingApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);

  readonly data = signal<EnvironmentData | null>(null);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly configuration = signal(GLOBAL);
  readonly query = signal('');

  readonly configurations = computed(() => {
    const names = Object.keys(this.data()?.['Application Constants'] ?? {}).filter(
      (name) => name !== GLOBAL,
    );
    return [GLOBAL, ...names.sort((a, b) => a.localeCompare(b))];
  });
  /** Gekozen tab; een onbekende configuratie in de URL valt terug op Global. */
  readonly activeTab = computed(() =>
    this.configurations().includes(this.configuration()) ? this.configuration() : GLOBAL,
  );
  readonly sections = computed(() => {
    const data = this.data();
    if (!data) return [];
    const query = this.query();
    const selected = this.activeTab();
    return [
      {
        id: 'constants',
        title: 'Application Constants',
        context: selected === GLOBAL ? 'Global' : selected,
        rows: toProperties(data['Application Constants']?.[selected], query),
        total: Object.keys(data['Application Constants']?.[selected] ?? {}).length,
      },
      {
        id: 'environment',
        title: 'Environment Variables',
        context: 'Process',
        rows: toProperties(data['Environment Variables'], query),
        total: Object.keys(data['Environment Variables'] ?? {}).length,
      },
      {
        id: 'system',
        title: 'System Properties',
        context: 'JVM',
        rows: toProperties(data['System Properties'], query),
        total: Object.keys(data['System Properties'] ?? {}).length,
      },
    ];
  });
  readonly matches = computed(() =>
    this.sections().reduce((sum, section) => sum + section.rows.length, 0),
  );

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.configuration.set(params.get('configuration') || GLOBAL);
      this.query.set(params.get('q') ?? '');
    });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.logging
      .environment()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(failureText(error, 'Fetching environment variables'));
        },
      });
  }

  choose(name: string): void {
    if (name === this.activeTab()) return;
    this.navigate({ configuration: name === GLOBAL ? null : name });
  }

  search(value: string): void {
    this.navigate({ q: value || null }, true);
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
