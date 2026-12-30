import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, timer } from 'rxjs';
import { ConfigurationsApi } from './configurations-api';
import {
  ConfigurationInfo,
  bannerStatus,
  hasVersions,
  loaderLabel,
  matches,
  stateChip,
  truncate,
} from './configurations';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { Impact, loadingImpact, reloadImpact, unknownImpact, withStage } from './impact';
import { ImpactData } from './impact-data';
import { failureText, isDenied } from './message-store-api';
import { ActionMenu, MenuItem } from './wearefrank/action-menu';
import {
  FfButton,
  FfCode,
  FfEmptyState,
  FfPageBanner,
  FfSearch,
  FfSkeleton,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
} from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

type Pending = { kind: 'reload'; name: string } | { kind: 'fullreload' };
export type Notice = { tone: 'success' | 'warn' | 'danger' | 'info'; text: string };

export const NOT_ALLOWED = 'Not allowed for your role';

@Component({
  selector: 'app-configurations-manage',
  imports: [
    ActionMenu,
    ConfirmDialog,
    FfButton,
    FfCode,
    FfEmptyState,
    FfPageBanner,
    FfSearch,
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
    StatusChip,
  ],
  templateUrl: './configurations-manage.html',
  styleUrl: './configurations.css',
})
export class ConfigurationsManage implements OnInit {
  private readonly configurations = inject(ConfigurationsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly frank = inject(FrankApi);
  private readonly permissions = this.frank.permissions;
  private readonly impactData = inject(ImpactData);
  private request?: Subscription;
  readonly impact = signal<Impact | null>(null);

  protected readonly loaderLabel = loaderLabel;
  protected readonly stateChip = stateChip;
  protected readonly hasVersions = hasVersions;
  protected readonly truncate = truncate;
  protected readonly bannerStatus = bannerStatus;

  readonly rows = signal<ConfigurationInfo[] | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly query = signal('');
  readonly notice = signal<Notice | null>(null);
  readonly pending = signal<Pending | null>(null);
  readonly busy = signal('');
  readonly can = (name: string) => this.permissions().has(name);

  readonly visible = computed(() =>
    (this.rows() ?? []).filter((row) => matches(row, this.query())),
  );
  readonly databaseCount = computed(() => (this.rows() ?? []).filter(hasVersions).length);

  readonly pageActions = computed<MenuItem[]>(() => [
    {
      id: 'download',
      label: 'Download active configurations',
      icon: 'download',
      disabledReason: this.can('downloadActiveConfigurations') ? undefined : NOT_ALLOWED,
    },
    {
      id: 'xml',
      label: 'Show configuration XML',
      icon: 'code',
      disabledReason: this.can('getConfigurationXML') ? undefined : NOT_ALLOWED,
    },
    {
      id: 'fullreload',
      label: 'Reload all configurations',
      icon: 'refresh',
      danger: true,
      disabledReason: this.can('fullAction') ? undefined : NOT_ALLOWED,
    },
  ]);

  readonly dialog = computed<Confirmation | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    if (pending.kind === 'fullreload')
      return {
        title: 'Reload all configurations?',
        consequence:
          'Frank stops and reloads all configurations of this instance, with the current active versions from the database and the directories.',
        target: [
          { label: 'Target', value: 'Whole instance' },
          { label: 'Configurations', value: String(this.rows()?.length ?? 0) },
        ],
        warning:
          'All adapters are briefly unavailable. Messages being processed right now can be interrupted.',
        confirmLabel: 'Reload all',
        danger: true,
        impact: this.impact(),
      };
    const row = this.rows()?.find((candidate) => candidate.name === pending.name);
    return {
      title: 'Reload configuration?',
      consequence: `Frank stops the adapters of “${pending.name}” and reloads the configuration${
        row && hasVersions(row) ? ', with the active version from the database' : ''
      }.`,
      target: [
        { label: 'Configuration', value: pending.name },
        ...(row?.version ? [{ label: 'Current version', value: row.version }] : []),
        { label: 'Source', value: loaderLabel(row?.type) },
      ],
      warning: 'The adapters of this configuration are briefly unavailable.',
      confirmLabel: 'Reload',
      impact: this.impact(),
    };
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((params) => this.query.set(params.get('q') ?? ''));
    this.load();
  }

  load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.configurations
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (rows) => {
          this.rows.set([...rows].sort((a, b) => a.name.localeCompare(b.name)));
          this.error.set('');
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.error.set(failureText(error, 'Fetching configurations'));
        },
      });
  }

  search(value: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q: value.trim() || null },
      replaceUrl: true,
    });
  }

  rowActions(row: ConfigurationInfo): MenuItem[] {
    const items: MenuItem[] = [];
    if (hasVersions(row))
      items.push({
        id: 'versions',
        label: 'Manage versions',
        icon: 'history',
        disabledReason: this.can('getConfigurationDetailsByName') ? undefined : NOT_ALLOWED,
      });
    items.push(
      {
        id: 'xml',
        label: 'Show XML',
        icon: 'code',
        disabledReason: this.can('getConfigurationByName') ? undefined : NOT_ALLOWED,
      },
      { id: 'status', label: 'Show adapters', icon: 'status' },
      {
        id: 'reload',
        label: 'Reload',
        icon: 'refresh',
        disabledReason: this.can('updateConfiguration') ? undefined : NOT_ALLOWED,
      },
    );
    return items;
  }

  onRowAction(row: ConfigurationInfo, id: string): void {
    if (id === 'versions') void this.router.navigate(['/configurations/manage', row.name]);
    else if (id === 'xml')
      void this.router.navigate(['/configurations'], { queryParams: { name: row.name } });
    else if (id === 'status')
      void this.router.navigate(['/status'], { queryParams: { configuration: row.name } });
    else if (id === 'reload') this.ask({ kind: 'reload', name: row.name });
  }

  onPageAction(id: string): void {
    if (id === 'download') this.downloadActive();
    else if (id === 'xml') void this.router.navigate(['/configurations']);
    else if (id === 'fullreload') this.ask({ kind: 'fullreload' });
  }

  /** Bevestiging openen en het impactvoorbeeld (adapters, berichten in verwerking) laden. */
  private ask(pending: Pending): void {
    const name = pending.kind === 'reload' ? pending.name : null;
    const finish = (impact: Impact) =>
      withStage(impact, {
        stage: this.frank.stage(),
        destructive: true,
        name: name ?? 'all configurations',
      });
    this.pending.set(pending);
    this.impact.set(finish(loadingImpact()));
    void (async () => {
      const adapters = await this.impactData.adapters();
      const relevant = (adapters ?? []).filter(
        (adapter) => name === null || adapter.configuration === name,
      );
      const inProcess = adapters ? await this.impactData.inProcessAll(relevant) : null;
      if (this.pending() !== pending) return;
      this.impact.set(
        finish(
          adapters
            ? reloadImpact({ configuration: name, adapters, inProcess })
            : unknownImpact('the adapter list could not be fetched.'),
        ),
      );
    })();
  }

  confirm(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (!pending) return;
    const target = pending.kind === 'reload' ? `“${pending.name}”` : 'all configurations';
    this.busy.set(target);
    this.notice.set(null);
    const request =
      pending.kind === 'reload'
        ? this.configurations.reload(pending.name)
        : this.configurations.fullReload();
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.notice.set({
          tone: 'success',
          text: `Frank accepted reloading ${target}. The status below comes from the next server check.`,
        });
        this.load();
        // Herladen loopt asynchroon; twee vertraagde controles tonen het resultaat zonder doorlopend te pollen.
        for (const delay of [1500, 5000])
          timer(delay)
            .pipe(takeUntilDestroyed(this.destroy))
            .subscribe(() => {
              this.busy.set('');
              this.load();
            });
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set('');
        this.notice.set({
          tone: 'danger',
          text: isDenied(error)
            ? `Frank refused reloading ${target} for your role.`
            : failureText(error, 'Reloading'),
        });
      },
    });
  }

  private downloadActive(): void {
    this.configurations
      .downloadActive()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () =>
          this.notice.set({ tone: 'success', text: 'Download of active configurations started.' }),
        error: (error: HttpErrorResponse) =>
          this.notice.set({ tone: 'danger', text: failureText(error, 'Downloading') }),
      });
  }
}
