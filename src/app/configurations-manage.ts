import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, timer } from 'rxjs';
import { ConfigurationsApi } from './configurations-api';
import {
  ConfigurationInfo,
  hasVersions,
  loaderLabel,
  matches,
  stateChip,
  truncate,
} from './configurations';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText, isDenied } from './message-store-api';
import { ActionMenu, MenuItem } from './wearefrank/action-menu';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

type Pending = { kind: 'reload'; name: string } | { kind: 'fullreload' };
export type Notice = { tone: 'success' | 'warn' | 'danger' | 'info'; text: string };

export const NOT_ALLOWED = 'Niet toegestaan voor jouw rol';

@Component({
  selector: 'app-configurations-manage',
  imports: [ActionMenu, ConfirmDialog, Icon, RouterLink, StatusChip],
  templateUrl: './configurations-manage.html',
  styleUrl: './configurations.css',
})
export class ConfigurationsManage implements OnInit {
  private readonly configurations = inject(ConfigurationsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly permissions = inject(FrankApi).permissions;
  private request?: Subscription;

  protected readonly loaderLabel = loaderLabel;
  protected readonly stateChip = stateChip;
  protected readonly hasVersions = hasVersions;
  protected readonly truncate = truncate;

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
      label: 'Actieve configuraties downloaden',
      icon: 'download',
      disabledReason: this.can('downloadActiveConfigurations') ? undefined : NOT_ALLOWED,
    },
    {
      id: 'xml',
      label: 'Configuratie-XML bekijken',
      icon: 'code',
      disabledReason: this.can('getConfigurationXML') ? undefined : NOT_ALLOWED,
    },
    {
      id: 'fullreload',
      label: 'Alle configuraties herladen',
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
        title: 'Alle configuraties herladen?',
        consequence:
          'Frank stopt en laadt alle configuraties van deze instantie opnieuw, met de huidige startversies uit de database en de mappen.',
        target: [
          { label: 'Doel', value: 'Hele instantie' },
          { label: 'Configuraties', value: String(this.rows()?.length ?? 0) },
        ],
        warning:
          'Alle adapters zijn kort niet beschikbaar. Berichten die op dit moment worden verwerkt, kunnen worden onderbroken.',
        confirmLabel: 'Alles herladen',
        danger: true,
      };
    const row = this.rows()?.find((candidate) => candidate.name === pending.name);
    return {
      title: 'Configuratie herladen?',
      consequence: `Frank stopt de adapters van “${pending.name}” en laadt de configuratie opnieuw${
        row && hasVersions(row) ? ', met de startversie uit de database' : ''
      }.`,
      target: [
        { label: 'Configuratie', value: pending.name },
        ...(row?.version ? [{ label: 'Huidige versie', value: row.version }] : []),
        { label: 'Bron', value: loaderLabel(row?.type) },
      ],
      warning: 'De adapters van deze configuratie zijn kort niet beschikbaar.',
      confirmLabel: 'Herladen',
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
          this.error.set(failureText(error, 'Configuraties ophalen'));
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
        label: 'Versies beheren',
        icon: 'history',
        disabledReason: this.can('getConfigurationDetailsByName') ? undefined : NOT_ALLOWED,
      });
    items.push(
      {
        id: 'xml',
        label: 'XML bekijken',
        icon: 'code',
        disabledReason: this.can('getConfigurationByName') ? undefined : NOT_ALLOWED,
      },
      { id: 'status', label: 'Adapters bekijken', icon: 'status' },
      {
        id: 'reload',
        label: 'Herladen',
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
    else if (id === 'reload') this.pending.set({ kind: 'reload', name: row.name });
  }

  onPageAction(id: string): void {
    if (id === 'download') this.downloadActive();
    else if (id === 'xml') void this.router.navigate(['/configurations']);
    else if (id === 'fullreload') this.pending.set({ kind: 'fullreload' });
  }

  confirm(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (!pending) return;
    const target = pending.kind === 'reload' ? `“${pending.name}”` : 'alle configuraties';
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
          text: `Frank heeft het herladen van ${target} geaccepteerd. De status hieronder komt uit de volgende servercontrole.`,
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
            ? `Frank heeft het herladen van ${target} geweigerd voor jouw rol.`
            : failureText(error, 'Herladen'),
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
          this.notice.set({ tone: 'success', text: 'Download van actieve configuraties gestart.' }),
        error: (error: HttpErrorResponse) =>
          this.notice.set({ tone: 'danger', text: failureText(error, 'Downloaden') }),
      });
  }
}
