import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, forkJoin, from, switchMap, timer } from 'rxjs';
import { ConfigurationsApi } from './configurations-api';
import {
  ConfigurationVersion,
  DiffLine,
  FileComparison,
  bannerStatus,
  compareArchives,
  matches,
  readCompare,
  sortVersions,
  writeCompare,
} from './configurations';
import { NOT_ALLOWED, Notice } from './configurations-manage';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { Impact, versionImpact, withStage } from './impact';
import { failureText, isDenied } from './message-store-api';
import { ActionMenu, MenuItem } from './wearefrank/action-menu';
import {
  FfButton,
  FfEmptyState,
  FfFormField,
  FfPageBanner,
  FfPageSection,
  FfPanel,
  FfSearch,
  FfSelect,
  FfSkeleton,
  FfTable,
  FfTableCell,
  FfTableContainer,
  FfTableHeaderCell,
  FfTableHeaderRow,
  FfTableRow,
} from '@frankframework/ui-angular';
import type { SelectOption } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';

type Pending =
  | { kind: 'activate' | 'delete'; version: ConfigurationVersion }
  | { kind: 'autoreload'; version: ConfigurationVersion; enabled: boolean }
  | { kind: 'reload' };

@Component({
  selector: 'app-configuration-versions',
  imports: [
    ActionMenu,
    ConfirmDialog,
    FfButton,
    FfEmptyState,
    FfFormField,
    FfPageBanner,
    FfPageSection,
    FfPanel,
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
    StatusChip,
  ],
  templateUrl: './configuration-versions.html',
  styleUrls: ['./configurations.css', './configuration-versions.css'],
})
export class ConfigurationVersions implements OnInit {
  private readonly configurations = inject(ConfigurationsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly frank = inject(FrankApi);
  private readonly permissions = this.frank.permissions;
  private request?: Subscription;
  private comparing?: Subscription;

  readonly name = signal('');
  readonly versions = signal<ConfigurationVersion[] | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly missing = signal(false);
  readonly query = signal('');
  readonly compare = signal<[string, string] | null>(null);
  /** Keuze in het vergelijkformulier; volgt de URL tot de gebruiker zelf kiest. */
  readonly compareLeft = linkedSignal<string | null>(() => this.compare()?.[0] ?? null);
  readonly compareRight = linkedSignal<string | null>(() => this.compare()?.[1] ?? null);
  readonly versionOptions = computed<SelectOption[]>(() =>
    (this.versions() ?? []).map((version) => ({
      value: version.version,
      label: version.version + (version.loaded ? ' (running)' : ''),
    })),
  );
  protected readonly bannerStatus = bannerStatus;
  readonly comparison = signal<FileComparison[] | null>(null);
  readonly compareError = signal('');
  readonly compareLoading = signal(false);
  readonly notice = signal<(Notice & { reload?: boolean }) | null>(null);
  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly can = (permission: string) => this.permissions().has(permission);

  readonly visible = computed(() =>
    sortVersions(this.versions() ?? []).filter((version) => matches(version, this.query())),
  );
  readonly running = computed(() => this.versions()?.find((version) => version.loaded));
  /** Herladen kan alleen bij een geladen versie; anders laden via PUT configurations (fullAction), zoals Frank vereist. */
  readonly canReload = computed(
    () =>
      !this.missing() &&
      (this.running() ? this.can('updateConfiguration') : this.can('fullAction')),
  );
  readonly startup = computed(() => this.versions()?.find((version) => version.active));
  /** Startversie wijkt af van wat draait: pas na herladen actief. */
  readonly drift = computed(() => {
    const startup = this.startup();
    const running = this.running();
    return !!startup && !!running && startup.version !== running.version;
  });
  readonly changedFiles = computed(
    () => (this.comparison() ?? []).filter((file) => file.status !== 'same').length,
  );

  /** Impactvoorbeeld uit de versielijst die de pagina al heeft. */
  readonly impact = computed<Impact | null>(() => {
    const pending = this.pending();
    if (!pending) return null;
    return withStage(
      versionImpact({
        kind: pending.kind,
        version: pending.kind === 'reload' ? undefined : pending.version,
        versions: this.versions() ?? [],
        enabled: pending.kind === 'autoreload' ? pending.enabled : undefined,
      }),
      {
        stage: this.frank.stage(),
        destructive: pending.kind === 'delete' || pending.kind === 'reload',
        name: this.name(),
      },
    );
  });

  readonly dialog = computed<Confirmation | null>(() => {
    const confirmation = this.confirmationText();
    return confirmation ? { ...confirmation, impact: this.impact() } : null;
  });

  private readonly confirmationText = computed<Confirmation | null>(() => {
    const pending = this.pending();
    const name = this.name();
    if (!pending) return null;
    if (pending.kind === 'reload')
      return {
        title: this.running() ? 'Reload configuration?' : 'Load configuration?',
        consequence: `Frank stops the adapters of “${name}” and loads the active version${
          this.startup() ? ` ${this.startup()!.version}` : ''
        } from the database.`,
        target: [
          { label: 'Configuration', value: name },
          { label: 'Running now', value: this.running()?.version ?? 'none' },
          { label: 'Will be loaded', value: this.startup()?.version ?? 'no active version' },
        ],
        warning: 'The adapters of this configuration are briefly unavailable.',
        confirmLabel: this.running() ? 'Reload' : 'Load',
      };
    const version = pending.version;
    const target = [
      { label: 'Configuration', value: name },
      { label: 'Version', value: version.version },
      ...(version.filename ? [{ label: 'File', value: version.filename }] : []),
    ];
    if (pending.kind === 'activate')
      return {
        title: 'Change active version?',
        consequence: `Version ${version.version} becomes the active version. Frank loads it on the next start or manual reload.${
          this.startup() ? ` Version ${this.startup()!.version} loses that mark.` : ''
        } What runs now keeps running until a reload.`,
        target,
        confirmLabel: 'Make active version',
      };
    if (pending.kind === 'autoreload')
      return {
        title: pending.enabled ? 'Turn on Auto Reload?' : 'Turn off Auto Reload?',
        consequence: pending.enabled
          ? `Frank loads version ${version.version} at the next scheduled reload, if this version is also the active version.`
          : `Version ${version.version} is no longer loaded automatically at a scheduled reload.`,
        target,
        confirmLabel: pending.enabled ? 'Turn on' : 'Turn off',
      };
    return {
      title: 'Delete version?',
      consequence: `Version ${version.version} is permanently deleted from the configuration database. This cannot be undone.`,
      target,
      warning: version.loaded
        ? 'This version is running now. It keeps running until a reload, but cannot be loaded after that.'
        : version.active
          ? 'This is the active version. Without another active version Frank no longer loads this configuration after a reload.'
          : undefined,
      confirmLabel: 'Delete',
      danger: true,
    };
  });

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.name.set(params.get('name') ?? '');
      this.versions.set(null);
      this.load();
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.query.set(params.get('q') ?? '');
      const pair = readCompare(params.get('compare'));
      const current = this.compare();
      if (pair?.join('\n') !== current?.join('\n')) {
        this.compare.set(pair);
        this.runCompare();
      }
    });
  }

  load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.configurations
      .versions(this.name())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (versions) => {
          this.versions.set(versions);
          this.missing.set(false);
          this.error.set('');
          this.loading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.loading.set(false);
          this.missing.set(error.status === 404);
          this.error.set(
            error.status === 404
              ? `Frank knows no loaded configuration “${this.name()}”. Versions are only visible for loaded configurations from the database.`
              : failureText(error, 'Fetching versions'),
          );
        },
      });
  }

  search(value: string): void {
    this.navigate({ q: value.trim() || null });
  }

  chooseCompare(left: string, right: string): void {
    this.navigate({
      compare: left && right && left !== right ? writeCompare([left, right]) : null,
    });
  }

  rowActions(version: ConfigurationVersion): MenuItem[] {
    const manage = this.can('manageConfiguration') ? undefined : NOT_ALLOWED;
    const download = this.can('downloadConfiguration') ? undefined : NOT_ALLOWED;
    const items: MenuItem[] = [];
    if (!version.active)
      items.push({
        id: 'activate',
        label: 'Make active version',
        icon: 'star',
        disabledReason: manage,
      });
    items.push({
      id: 'autoreload',
      label: version.autoreload ? 'Turn off Auto Reload' : 'Turn on Auto Reload',
      icon: 'clock',
      disabledReason: manage,
    });
    const running = this.running();
    if (running && running.version !== version.version)
      items.push({
        id: 'compare',
        label: `Compare with running version`,
        icon: 'compare',
        disabledReason: download,
      });
    items.push(
      { id: 'download', label: 'Download', icon: 'download', disabledReason: download },
      {
        id: 'delete',
        label: 'Delete version',
        icon: 'trash',
        danger: true,
        disabledReason: this.can('deleteConfiguration') ? undefined : NOT_ALLOWED,
      },
    );
    return items;
  }

  onRowAction(version: ConfigurationVersion, id: string): void {
    if (id === 'activate' || id === 'delete') this.pending.set({ kind: id, version });
    else if (id === 'autoreload')
      this.pending.set({ kind: 'autoreload', version, enabled: !version.autoreload });
    else if (id === 'compare') this.chooseCompare(this.running()!.version, version.version);
    else if (id === 'download')
      this.configurations
        .downloadVersion(this.name(), version.version)
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          error: (error: HttpErrorResponse) =>
            this.notice.set({ tone: 'danger', text: failureText(error, 'Downloading') }),
        });
  }

  fileLabel(status: FileComparison['status']): string {
    return {
      added: 'New',
      removed: 'Removed',
      changed: 'Changed',
      skipped: 'Binary changed',
      same: 'Same',
    }[status];
  }

  mark(kind: DiffLine['kind']): string {
    return { add: '+', del: '−', same: ' ', gap: '⋯' }[kind];
  }

  askReload(): void {
    this.pending.set({ kind: 'reload' });
  }

  confirm(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (!pending) return;
    const name = this.name();
    const request =
      pending.kind === 'reload'
        ? this.running()
          ? this.configurations.reload(name)
          : this.configurations.load(name)
        : pending.kind === 'activate'
          ? this.configurations.activate(name, pending.version.version)
          : pending.kind === 'autoreload'
            ? this.configurations.autoReload(name, pending.version.version, pending.enabled)
            : this.configurations.remove(name, pending.version.version);
    const success: Record<Pending['kind'], string> = {
      reload: `Frank accepted ${this.running() ? 'reloading' : 'loading'} “${name}”. The flags below come from the next check.`,
      activate: `Version ${'version' in pending ? pending.version.version : ''} is now the active version. Reload the configuration to run it.`,
      autoreload: `Auto Reload is turned ${'enabled' in pending && pending.enabled ? 'on' : 'off'} for version ${'version' in pending ? pending.version.version : ''}.`,
      delete: `Version ${'version' in pending ? pending.version.version : ''} deleted.`,
    };
    this.busy.set(true);
    this.notice.set(null);
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: () => {
        this.notice.set({
          tone: 'success',
          text: success[pending.kind],
          reload: pending.kind === 'activate' && this.canReload(),
        });
        this.load();
        // Verwijderen en herladen verlopen asynchroon in Frank: één vertraagde controle.
        timer(1500)
          .pipe(takeUntilDestroyed(this.destroy))
          .subscribe(() => {
            this.busy.set(false);
            this.load();
          });
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.notice.set({
          tone: 'danger',
          text: isDenied(error)
            ? 'Frank refused this action for your role.'
            : failureText(error, 'The action'),
        });
        this.load();
      },
    });
  }

  private navigate(params: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: params,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private runCompare(): void {
    this.comparing?.unsubscribe();
    this.comparison.set(null);
    this.compareError.set('');
    const pair = this.compare();
    if (!pair) return;
    if (!this.can('downloadConfiguration')) {
      this.compareError.set('Your role may not download versions, so comparing is not possible.');
      return;
    }
    this.compareLoading.set(true);
    const name = this.name() || this.route.snapshot.paramMap.get('name') || '';
    this.comparing = forkJoin(
      pair.map((version) => this.configurations.versionArchive(name, version)),
    )
      .pipe(
        switchMap(([left, right]) =>
          from(
            Promise.all([left.body!.arrayBuffer(), right.body!.arrayBuffer()]).then(([a, b]) =>
              compareArchives(new Uint8Array(a), new Uint8Array(b)),
            ),
          ),
        ),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: (result) => {
          this.comparison.set(result);
          this.compareLoading.set(false);
        },
        error: (error: unknown) => {
          this.compareLoading.set(false);
          this.compareError.set(
            error instanceof HttpErrorResponse
              ? failureText(error, 'Fetching versions for comparison')
              : error instanceof Error
                ? error.message
                : 'Comparing failed.',
          );
        },
      });
  }
}
