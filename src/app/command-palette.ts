import { HttpClient } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Subscription, forkJoin } from 'rxjs';
import { Aggregator } from './aggregator';
import { ClusterService, POLL_INTERVAL, memberHost } from './cluster';
import { FrankApi } from './frank-api';
import { RecentTargets } from './recent-targets';
import { Icon } from './wearefrank/icon';
import { GROUPS, SearchResult, SearchSource, buildIndex, search } from './search-index';

interface AdapterSummary {
  configuration: string;
  name: string;
  receivers?: Array<{ name: string; transactionalStores?: Record<string, { name: string }> }>;
}

@Component({
  selector: 'app-command-palette',
  imports: [Icon],
  templateUrl: './command-palette.html',
  styleUrl: './command-palette.css',
  host: { '(document:keydown)': 'shortcut($event)' },
})
export class CommandPalette {
  private readonly http = inject(HttpClient);
  private readonly api = inject(FrankApi);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly recent = inject(RecentTargets);
  private readonly cluster = inject(ClusterService);
  private readonly aggregator = inject(Aggregator);
  /** All instances: namen uit de gedeelde aggregator, elke adapter met zijn instantie. */
  private readonly aggregatedObjects = computed<Pick<SearchSource, 'configurations' | 'adapters'>>(
    () => ({
      configurations: this.aggregator.configurations().map(({ name, type }) => ({ name, type })),
      adapters: this.aggregator.adapters().map((adapter) => ({
        configuration: adapter.configuration,
        name: adapter.name,
        receivers: (adapter.receivers ?? []).map((receiver) => receiver.name),
        stores: (adapter.receivers ?? []).flatMap((receiver) =>
          Object.values(receiver.transactionalStores ?? {}).map((store) => ({
            receiver: receiver.name,
            state: store.name,
          })),
        ),
        instance: adapter.instance
          ? { key: adapter.instance.memberKey, label: adapter.instance.memberLabel }
          : undefined,
      })),
    }),
  );
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private request?: Subscription;
  private opener: HTMLElement | null = null;

  readonly environment = input<SearchSource['environment']>();
  readonly open = signal(false);
  readonly query = signal('');
  readonly active = signal(0);
  readonly loading = signal(false);
  readonly failed = signal(false);
  private readonly objects = signal<Pick<SearchSource, 'configurations' | 'adapters'>>({});
  private readonly jobs = signal<NonNullable<SearchSource['jobs']>>([]);
  /** Koppelt de glyph uit de zoekindex aan het outline-iconenset van de navigatie. */
  protected iconName(glyph: string): string {
    return (
      (
        {
          '◷': 'status',
          '≋': 'logging',
          '▤': 'configurations',
          '◴': 'scheduler',
          '◉': 'monitors',
          '⚗': 'testing',
          '▥': 'stats',
          '▣': 'empty',
        } as Record<string, string>
      )[glyph] ?? 'grid'
    );
  }

  readonly shortcutLabel = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

  readonly results = computed(() =>
    search(
      buildIndex({
        permissions: this.api.permissions(),
        environment: this.environment(),
        ...(this.cluster.aggregated() ? this.aggregatedObjects() : this.objects()),
        jobs: this.jobs(),
        recent: this.recent.items(),
        instances: this.cluster.members().map((member) => ({
          key: this.cluster.key(member),
          label: this.cluster.label(member),
          host: member.attributes?.name ?? memberHost(member),
          address: member.address,
          version: member.attributes?.version,
        })),
      }),
      this.query(),
    ),
  );
  readonly groups = computed(() =>
    GROUPS.map((name) => ({
      name,
      items: this.results().filter((result) => result.group === name),
    })).filter((group) => group.items.length),
  );
  readonly activeId = computed(() => this.results()[this.active()]?.id);

  // Namen bevatten spaties; een IDREF voor aria-activedescendant mag dat niet.
  optionId(result: SearchResult): string {
    return 'palette-opt-' + this.results().indexOf(result);
  }

  shortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (this.open()) this.close();
      else this.show();
    }
  }

  show(): void {
    if (this.open()) return;
    this.opener = document.activeElement as HTMLElement | null;
    this.query.set('');
    // Direct leegmaken: de [value]-binding ziet '' niet altijd als wijziging.
    this.field().nativeElement.value = '';
    this.active.set(0);
    this.open.set(true);
    this.dialog().nativeElement.showModal();
    this.field().nativeElement.focus();
    this.load();
  }

  /** Openen met tekst die al getypt werd voordat het venster bestond. */
  showWith(text: string, submit = false): void {
    this.show();
    if (!text) return;
    this.field().nativeElement.value = text;
    this.changeQuery(text);
    const result = submit ? this.results()[0] : undefined;
    if (result) this.go(result.url);
  }

  close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.request?.unsubscribe();
    this.dialog().nativeElement.close();
    this.opener?.focus();
  }

  changeQuery(value: string): void {
    this.query.set(value);
    this.active.set(0);
  }

  key(event: KeyboardEvent): void {
    const count = this.results().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (count)
        this.active.update(
          (index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count,
        );
    } else if (event.key === 'Home' || event.key === 'End') {
      if (!count) return;
      event.preventDefault();
      this.active.set(event.key === 'Home' ? 0 : count - 1);
    } else if (event.key === 'Escape') {
      // Chrome wist anders eerst het zoekveld; Escape sluit altijd direct.
      event.preventDefault();
      this.close();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = this.results()[this.active()];
      if (result) this.go(result.url);
    }
  }

  go(url: string, event?: MouseEvent): void {
    // Een gewone klik blijft in de app; Ctrl/Cmd-klik opent de directe link elders.
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0)) return;
    event?.preventDefault();
    this.opener = null;
    this.close();
    void this.router.navigateByUrl(url);
  }

  href(url: string): string {
    return '#' + url;
  }

  /** Alleen groep en naam van jobs; meldingen en jobdata blijven buiten de index. */
  private loadJobs(): void {
    if (!this.api.permissions().has('getSchedules')) {
      this.jobs.set([]);
      return;
    }
    this.http
      .get<{ jobs?: Record<string, Array<{ name: string; group?: string }>> }>(
        this.api.apiRoot + 'schedules',
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) =>
          this.jobs.set(
            Object.entries(data.jobs ?? {}).flatMap(([group, jobs]) =>
              jobs.map((job) => ({ group: job.group ?? group, name: job.name })),
            ),
          ),
        error: () => this.jobs.set([]),
      });
  }

  private load(): void {
    if (this.cluster.aggregated()) {
      // Geen calls op een willekeurig sessiedoel: jobs zijn per instantie, adapters uit de aggregator.
      this.jobs.set([]);
      if (this.api.permissions().has('getAdapters')) void this.aggregator.refresh(POLL_INTERVAL);
      return;
    }
    this.loadJobs();
    if (!this.api.permissions().has('getAdapters')) {
      this.objects.set({});
      return;
    }
    this.loading.set(true);
    this.failed.set(false);
    this.request = forkJoin({
      configurations: this.http.get<Array<{ name: string; type?: string }>>(
        this.api.apiRoot + 'server/configurations',
      ),
      // Alleen receivers: berichten en payloads worden niet opgevraagd.
      adapters: this.http.get<Record<string, AdapterSummary>>(this.api.apiRoot + 'adapters', {
        params: { expanded: 'receivers' },
      }),
    })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: ({ configurations, adapters }) => {
          // Neem alleen namen over, zodat overige velden nooit in de index belanden.
          this.objects.set({
            configurations: configurations.map(({ name, type }) => ({ name, type })),
            adapters: Object.values(adapters).map((adapter) => ({
              configuration: adapter.configuration,
              name: adapter.name,
              receivers: (adapter.receivers ?? []).map((receiver) => receiver.name),
              stores: (adapter.receivers ?? []).flatMap((receiver) =>
                Object.values(receiver.transactionalStores ?? {}).map((store) => ({
                  receiver: receiver.name,
                  state: store.name,
                })),
              ),
            })),
          });
          this.loading.set(false);
        },
        error: () => {
          // Geweigerd of mislukt: oude namen niet doorzoekbaar laten.
          this.objects.set({});
          this.loading.set(false);
          this.failed.set(true);
        },
      });
  }
}
