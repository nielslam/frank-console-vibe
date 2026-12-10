import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, forkJoin, from, switchMap, timer } from 'rxjs';
import { ConfigurationsApi } from './configurations-api';
import {
  ConfigurationVersion,
  DiffLine,
  FileComparison,
  compareArchives,
  matches,
  readCompare,
  sortVersions,
  writeCompare,
} from './configurations';
import { NOT_ALLOWED, Notice } from './configurations-manage';
import { Confirmation, ConfirmDialog } from './confirm-dialog';
import { FrankApi } from './frank-api';
import { failureText, isDenied } from './message-store-api';
import { ActionMenu, MenuItem } from './wearefrank/action-menu';
import { Icon } from './wearefrank/icon';
import { StatusChip } from './wearefrank/status-chip';

type Pending =
  | { kind: 'activate' | 'delete'; version: ConfigurationVersion }
  | { kind: 'autoreload'; version: ConfigurationVersion; enabled: boolean }
  | { kind: 'reload' };

@Component({
  selector: 'app-configuration-versions',
  imports: [ActionMenu, ConfirmDialog, Icon, RouterLink, StatusChip],
  templateUrl: './configuration-versions.html',
  styleUrls: ['./configurations.css', './configuration-versions.css'],
})
export class ConfigurationVersions implements OnInit {
  private readonly configurations = inject(ConfigurationsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly permissions = inject(FrankApi).permissions;
  private request?: Subscription;
  private comparing?: Subscription;

  readonly name = signal('');
  readonly versions = signal<ConfigurationVersion[] | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly missing = signal(false);
  readonly query = signal('');
  readonly compare = signal<[string, string] | null>(null);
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

  readonly dialog = computed<Confirmation | null>(() => {
    const pending = this.pending();
    const name = this.name();
    if (!pending) return null;
    if (pending.kind === 'reload')
      return {
        title: this.running() ? 'Configuratie herladen?' : 'Configuratie laden?',
        consequence: `Frank stopt de adapters van “${name}” en laadt de startversie${
          this.startup() ? ` ${this.startup()!.version}` : ''
        } uit de database.`,
        target: [
          { label: 'Configuratie', value: name },
          { label: 'Draait nu', value: this.running()?.version ?? 'geen' },
          { label: 'Wordt geladen', value: this.startup()?.version ?? 'geen startversie' },
        ],
        warning: 'De adapters van deze configuratie zijn kort niet beschikbaar.',
        confirmLabel: this.running() ? 'Herladen' : 'Laden',
      };
    const version = pending.version;
    const target = [
      { label: 'Configuratie', value: name },
      { label: 'Versie', value: version.version },
      ...(version.filename ? [{ label: 'Bestand', value: version.filename }] : []),
    ];
    if (pending.kind === 'activate')
      return {
        title: 'Startversie wijzigen?',
        consequence: `Versie ${version.version} wordt de startversie. Frank laadt haar bij de volgende start of handmatige herlaadactie.${
          this.startup() ? ` Versie ${this.startup()!.version} verliest die markering.` : ''
        } Wat nu draait, blijft draaien tot herladen.`,
        target,
        confirmLabel: 'Startversie maken',
      };
    if (pending.kind === 'autoreload')
      return {
        title: pending.enabled ? 'Auto Reload aanzetten?' : 'Auto Reload uitzetten?',
        consequence: pending.enabled
          ? `Frank laadt versie ${version.version} bij het volgende geplande herlaadmoment, als deze versie ook de startversie is.`
          : `Versie ${version.version} wordt niet meer automatisch geladen bij een gepland herlaadmoment.`,
        target,
        confirmLabel: pending.enabled ? 'Aanzetten' : 'Uitzetten',
      };
    return {
      title: 'Versie verwijderen?',
      consequence: `Versie ${version.version} wordt definitief uit de configuratiedatabase verwijderd. Dit kan niet ongedaan worden gemaakt.`,
      target,
      warning: version.loaded
        ? 'Deze versie draait nu. Ze blijft draaien tot herladen, maar kan daarna niet meer worden geladen.'
        : version.active
          ? 'Dit is de startversie. Zonder andere startversie laadt Frank deze configuratie niet meer na herladen.'
          : undefined,
      confirmLabel: 'Verwijderen',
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
              ? `Frank kent geen geladen configuratie “${this.name()}”. Versies zijn alleen zichtbaar voor geladen configuraties uit de database.`
              : failureText(error, 'Versies ophalen'),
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
        label: 'Startversie maken',
        icon: 'star',
        disabledReason: manage,
      });
    items.push({
      id: 'autoreload',
      label: version.autoreload ? 'Auto Reload uitzetten' : 'Auto Reload aanzetten',
      icon: 'clock',
      disabledReason: manage,
    });
    const running = this.running();
    if (running && running.version !== version.version)
      items.push({
        id: 'compare',
        label: `Vergelijken met draaiende versie`,
        icon: 'compare',
        disabledReason: download,
      });
    items.push(
      { id: 'download', label: 'Downloaden', icon: 'download', disabledReason: download },
      {
        id: 'delete',
        label: 'Versie verwijderen',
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
            this.notice.set({ tone: 'danger', text: failureText(error, 'Downloaden') }),
        });
  }

  fileLabel(status: FileComparison['status']): string {
    return {
      added: 'Nieuw',
      removed: 'Verwijderd',
      changed: 'Gewijzigd',
      skipped: 'Binair gewijzigd',
      same: 'Gelijk',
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
      reload: `Frank heeft het ${this.running() ? 'herladen' : 'laden'} van “${name}” geaccepteerd. De vlaggen hieronder komen uit de volgende controle.`,
      activate: `Versie ${'version' in pending ? pending.version.version : ''} is nu de startversie. Herlaad de configuratie om haar te laten draaien.`,
      autoreload: `Auto Reload is ${'enabled' in pending && pending.enabled ? 'aangezet' : 'uitgezet'} voor versie ${'version' in pending ? pending.version.version : ''}.`,
      delete: `Versie ${'version' in pending ? pending.version.version : ''} is verwijderd.`,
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
            ? 'Frank heeft deze actie geweigerd voor jouw rol.'
            : failureText(error, 'De actie'),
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
      this.compareError.set('Je rol mag versies niet downloaden, dus vergelijken kan niet.');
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
              ? failureText(error, 'Versies ophalen voor vergelijking')
              : error instanceof Error
                ? error.message
                : 'Vergelijken is mislukt.',
          );
        },
      });
  }
}
