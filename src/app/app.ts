import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { Subscription, filter, map, switchMap } from 'rxjs';
import {
  ALL_MEMBERS,
  REACH_TEXT,
  ClusterMember,
  ClusterService,
  POLL_INTERVAL,
  memberFromUrl,
  memberHost,
  memberParam,
  resolveMember,
} from './cluster';
import { FrankApi, ServerInfo, permittedLinks } from './frank-api';
import { CommandPalette } from './command-palette';
import { Watchlist } from './watchlist';
import { RecentItems } from './recent-items';
import { InstancePicker } from './instance-picker';
import { NAVIGATION, menuItemFor, navLabel, navigation, permitted } from './search-index';
import { Aggregator } from './aggregator';
import {
  FfAppLogo,
  FfBreadcrumb,
  FfBreadcrumbItem,
  FfBreadcrumbLink,
  FfButton,
  FfEmptyState,
  FfSkeleton,
  FfNavItem,
  FfPageBanner,
} from '@frankframework/ui-angular';
import { DtapChip } from './wearefrank/dtap-chip';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';
import { StatusChip } from './wearefrank/status-chip';
import { SettingsService } from './settings/settings.service';
import { ViewMode } from './settings/view-mode';

type Connection = 'loading' | 'ready' | 'offline' | 'forbidden' | 'error' | 'login' | 'signing-out';

const RETURN = 'frank-console:return';
/** Afgeleid recht: alleen met clusterleden bestaat het scherm Instances. */
export const CLUSTER_PERMISSION = 'clusterMembers';
function belongsTo(path: string, destination: string): boolean {
  return path === destination || path.startsWith(destination + '/');
}

/**
 * Schermen die in 'All instances' alle members samen tonen. Andere schermen werken per instantie
 * en vragen dan eerst expliciet welke (geen stille keuze).
 */
export function aggregatable(path: string): boolean {
  // /settings hoort bij de viewer, niet bij een instantie: nooit eerst een instantie kiezen.
  return ['/status', '/instances', '/statistics', '/settings'].includes(path) || isStatistics(path);
}

function isStatistics(path: string): boolean {
  return /^\/[^/]+\/adapter\/[^/]+\/statistics$/.test(path);
}

/** Oude hashpaden van de specialistische tools; ze horen in de zijbalk bij Geavanceerd (#12). */
const ADVANCED_SECTIONS = [
  'jdbc',
  'ibisstore-summary',
  'liquibase',
  'jms',
  'inlinestores',
  'webservices',
  'security-items',
  'websocket-test',
  'iaf-update',
  'customView',
];

/** Sectie in de zijbalk; de oude test- en beheerpaden horen bij Testen en Geavanceerd. */
export function sectionOf(path: string): string {
  const first = path.split(/[/?#]/)[1] ?? '';
  if (first === 'test-pipeline' || first === 'test-service-listener') return 'testing';
  return ADVANCED_SECTIONS.includes(first) ? 'advanced' : first;
}

/** Custom view: contextscherm zonder upstream-guard; iedere consolerol (#12). */
export function isCustomView(path: string): boolean {
  return /^\/customView\/[^/]+$/.test(path);
}

/** Meest specifieke bestemming: `/configurations/upload` wint van `/configurations`. */
export function destinationFor(path: string) {
  return NAVIGATION.filter((item) => belongsTo(path, item.path)).sort(
    (a, b) => b.path.length - a.path.length,
  )[0];
}

/** Versies van één configuratie: contextscherm onder Configuraties met eigen leesrecht. */
export function isVersions(path: string): boolean {
  return /^\/configurations\/manage\/[^/]+$/.test(path);
}

/** Eén logbestand: `/logging/:directory/:file`, maar niet het subpad `/logging/settings/add`. */
export function isLogFile(path: string): boolean {
  return /^\/logging\/[^/]+\/[^/]+$/.test(path) && path !== '/logging/settings/add';
}

/**
 * Contextschermen onder Scheduler en Monitors met hun eigen recht, zoals upstream v10.3.0:
 * job wijzigen (`updateSchedule`), trigger toevoegen (`addTrigger`) of wijzigen (`updateTrigger`).
 */
export function schedulingRoute(path: string): { title: string; permission: string } | null {
  if (/^\/scheduler\/edit\/[^/]+\/[^/]+$/.test(path))
    return { title: 'Edit Job', permission: 'updateSchedule' };
  if (/^\/monitors\/[^/]+\/triggers\/new$/.test(path))
    return { title: 'Add Trigger', permission: 'addTrigger' };
  if (/^\/monitors\/[^/]+\/triggers\/[^/]+$/.test(path))
    return { title: 'Edit Trigger', permission: 'updateTrigger' };
  return null;
}

const STORAGE_TITLES: Record<string, string> = { list: 'Message storage', message: 'Message' };

/** Berichtopslag: 'list' voor de lijst (en het kale ouderpad), 'message' voor één bericht. */
export function storageRoute(path: string): 'list' | 'message' | null {
  const match =
    /^\/[^/]+\/adapters\/[^/]+\/(?:receivers|pipes)\/[^/]+(?:\/stores\/[^/]+(\/messages\/[^/]+)?)?$/.exec(
      path,
    );
  return match ? (match[1] ? 'message' : 'list') : null;
}

/** Menu-item voor contextschermen zonder eigen bestemming (statistieken per adapter, opslag). */
export function activeMenuItem(path: string): string | undefined {
  if (isStatistics(path)) return '/statistics';
  if (storageRoute(path)) return '/status';
  if (isCustomView(path)) return '/advanced';
  return menuItemFor(path);
}

const ICONS: Record<string, string> = {
  '/statistics': 'stats',
  '/configurations/manage': 'configurations',
  '/testing/ladybug': 'search',
  '/ibisstore-summary': 'empty',
  '/jdbc/execute-query': 'code',
  '/jdbc/browse-tables': 'grid',
  '/jms/browse-queue': 'link',
  '/jms/send-message': 'external',
  '/environment-variables': 'environment',
  '/connections': 'link',
  '/webservices': 'external',
  '/security-items': 'settings',
  '/logging/settings': 'settings',
  '/settings': 'advanced',
  '/configurations': 'code',
};

@Component({
  selector: 'app-root',
  imports: [
    CommandPalette,
    DtapChip,
    FfAppLogo,
    FfBreadcrumb,
    FfBreadcrumbItem,
    FfBreadcrumbLink,
    FfButton,
    FfEmptyState,
    FfSkeleton,
    FfNavItem,
    FfPageBanner,
    Icon,
    InstancePicker,
    NgTemplateOutlet,
    PageHeader,
    RouterLink,
    RouterOutlet,
    StatusChip,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown)': 'onDocumentKeydown($event)',
  },
})
export class App implements OnInit {
  private readonly api = inject(FrankApi);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
  protected readonly cluster = inject(ClusterService);
  private readonly aggregator = inject(Aggregator);
  private readonly documentTitle = inject(Title);
  /** Browsertab: '<pagina> - Frank!Console'. */
  private readonly syncTitle = effect(() => {
    const page = this.pageTitle();
    this.documentTitle.setTitle(page ? `${page} - Frank!Console` : 'Frank!Console');
  });
  private pending?: Subscription;
  readonly currentPath = signal('/status');
  readonly state = signal<Connection>('loading');
  readonly info = signal<ServerInfo | null>(null);
  readonly links = this.api.permissions;
  readonly incident = signal('');
  readonly environment = computed(() => {
    const server = this.info();
    if (!server) return undefined;
    // In een cluster komt de data van het gekozen member; de instantienaam van de console zegt dan niets.
    const member = this.cluster.selected();
    return {
      // Over alle instanties is er geen eenduidige stage (server/info komt van één willekeurig member).
      stage: this.cluster.aggregated() ? '' : (server['dtap.stage'] ?? ''),
      instance: this.cluster.aggregated()
        ? 'All instances'
        : member
          ? this.cluster.label(member)
          : server.instance.name,
    };
  });
  /** Simple/Advanced en dichtheid; injecteren zet ook data-view/data-density op <html>. */
  readonly view = inject(ViewMode);
  private readonly settings = inject(SettingsService);
  private readonly recentItems = inject(RecentItems);
  private readonly watchlist = inject(Watchlist);
  readonly navigation = computed(() => navigation(this.links(), this.view.mode()));
  readonly navLabel = navLabel;
  /** Menu op smalle schermen: lade achter de knop Menu; sluit na elke navigatie. */
  readonly menuOpen = signal(false);
  /** Smal scherm (lade-modus, zie app.css ≤760px). */
  private readonly narrowQuery =
    typeof matchMedia === 'function' ? matchMedia('(max-width: 760px)') : undefined;
  private readonly narrow = signal(this.narrowQuery?.matches ?? false);
  private readonly watchNarrow = this.narrowQuery?.addEventListener('change', (e) =>
    this.narrow.set(e.matches),
  );
  /** Open lade: modaal; de rest van de pagina is inert zodat Tab in het menu blijft. */
  readonly drawerOpen = computed(() => this.menuOpen() && this.narrow());
  private readonly menuButton = viewChild('menuButton', { read: ElementRef });

  private readonly palette = viewChild(CommandPalette);
  /** Ctrl/Cmd+K tijdens het laden gaat niet verloren: het zoekvenster opent zodra de shell klaar is. */
  private readonly pendingPalette = signal(false);
  private typedAhead = '';
  private submitAhead = false;
  private readonly openPendingPalette = effect(() => {
    const palette = this.palette();
    if (!palette || !this.pendingPalette()) return;
    this.pendingPalette.set(false);
    palette.showWith(this.typedAhead, this.submitAhead);
    this.typedAhead = '';
    this.submitAhead = false;
  });

  onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.drawerOpen()) {
      event.preventDefault();
      this.closeMenu(true);
      return;
    }
    if (this.palette()) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.typedAhead = '';
      this.submitAhead = false;
      this.pendingPalette.set(!this.bare());
    } else if (
      this.pendingPalette() &&
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      // Typen vóór het zoekvenster er is: bewaren en straks invullen.
      event.preventDefault();
      this.typedAhead += event.key;
    } else if (this.pendingPalette() && event.key === 'Enter') {
      event.preventDefault();
      this.submitAhead = true;
    }
  }

  toggleMenu(): void {
    if (this.menuOpen()) return this.closeMenu(true);
    this.menuOpen.set(true);
    // Focus naar het eerste menu-item zodra de lade zichtbaar is.
    afterNextRender(
      () => {
        if (this.drawerOpen()) document.querySelector<HTMLElement>('#sidebar .nav-list a')?.focus();
      },
      { injector: this.injector },
    );
  }

  closeMenu(returnFocus = false): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    // Na het opheffen van inert (volgende render) kan de knop weer focus krijgen.
    if (returnFocus)
      afterNextRender(() => this.menuButton()?.nativeElement.focus(), { injector: this.injector });
  }
  /** Het ene menu-item dat bij dit scherm hoort (langste overeenkomst, ouder voor subschermen). */
  readonly activeItem = computed(() => activeMenuItem(this.currentPath()));

  readonly pageTitle = computed(
    () =>
      (isStatistics(this.currentPath()) ? 'Adapter Statistics' : undefined) ??
      STORAGE_TITLES[storageRoute(this.currentPath()) ?? ''] ??
      (isVersions(this.currentPath()) ? 'Configuration Versions' : undefined) ??
      (isLogFile(this.currentPath()) ? 'Log File' : undefined) ??
      schedulingRoute(this.currentPath())?.title ??
      (isCustomView(this.currentPath()) ? 'Custom view' : undefined) ??
      destinationFor(this.currentPath())?.title ??
      ({ '/login': 'Sign In', '/logout': 'Sign Out', '/error': 'Error' } as Record<string, string>)[
        this.currentPath()
      ] ??
      'Page Not Found',
  );
  /** Zonder sessie geen rail en contextpaneel: alleen een gecentreerde kaart. */
  readonly bare = computed(() =>
    ['login', 'offline', 'error', 'forbidden', 'signing-out'].includes(this.state()),
  );
  readonly allowed = computed(() => {
    if (isStatistics(this.currentPath())) return this.links().has('getAdapterStatistics');
    // Zelfde keten als upstream v10.3.0: ouder browseMessages, lijst browseMessage, bericht downloadMessage.
    const storage = storageRoute(this.currentPath());
    if (storage)
      return (
        this.links().has('browseMessages') &&
        this.links().has(storage === 'list' ? 'browseMessage' : 'downloadMessage')
      );
    // Server staat versies lezen toe voor alle rollen; mutaties toetsen hun eigen recht in het scherm.
    if (isVersions(this.currentPath())) return this.links().has('getConfigurationDetailsByName');
    // Upstream v10.3.0: bestand vraagt getFileContent.
    if (isLogFile(this.currentPath())) return this.links().has('getFileContent');
    const scheduling = schedulingRoute(this.currentPath());
    if (scheduling) return this.links().has(scheduling.permission);
    if (isCustomView(this.currentPath())) return this.links().has('getServiceListeners');
    const item = destinationFor(this.currentPath());
    return !item || permitted(item, this.links());
  });

  /** Instantie waar de getoonde data vandaan komt (alleen met clusterleden). */
  readonly instance = computed(() => {
    if (this.cluster.aggregated()) {
      const members = this.cluster.members();
      const reach = this.cluster.reach();
      const down = members.filter((m) => ['timeout', 'error'].includes(reach[m.id]?.reach ?? ''));
      return {
        label: 'All instances',
        host: `${members.length} instances`,
        address: down.length ? `${down.length} not answering` : 'combined view',
        version: '',
        reach: down.length ? 'timeout' : 'ok',
      };
    }
    const member = this.cluster.selected();
    if (!member) return null;
    const reach = this.cluster.reach()[member.id]?.reach;
    return {
      label: this.cluster.label(member),
      host: member.attributes?.name ?? memberHost(member),
      address: member.address,
      version: member.attributes?.version ?? '',
      reach: reach === 'timeout' || reach === 'error' || reach === 'gone' ? reach : 'ok',
    };
  });
  readonly switchOpen = signal(false);

  /** Bereikbaarheid per member, met dezelfde woorden als het overzicht. */
  reachOf(member: ClusterMember): string {
    return this.cluster.reach()[member.id]?.reach ?? 'ok';
  }

  reachText(reach: string): string {
    return REACH_TEXT[reach] ?? reach;
  }

  /** Bij dubbele instantienamen (replica's) is de host het onderscheidende label. */
  switchLabel(member: ClusterMember): string {
    const members = this.cluster.members();
    return members.filter((m) => m.name === member.name).length > 1
      ? memberHost(member)
      : member.name;
  }

  closeSwitch(focusBadge = false): void {
    if (!this.switchOpen()) return;
    this.switchOpen.set(false);
    if (focusBadge)
      (document.querySelector('[data-testid="instance-badge"]') as HTMLElement | null)?.focus();
  }

  onSwitchFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as HTMLElement).contains(next)) return;
    if (next) this.closeSwitch();
  }

  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target && !target.closest('.instance-switch')) this.closeSwitch();
  }

  memberKey(member: ClusterMember): string {
    return this.cluster.key(member);
  }

  memberHost(member: ClusterMember): string {
    return member.attributes?.name ?? memberHost(member);
  }

  /** Dit scherm werkt per instantie; in 'All instances' kiest de gebruiker er eerst één. */
  readonly needsInstance = computed(
    () =>
      this.cluster.aggregated() &&
      !aggregatable(this.currentPath()) &&
      this.pageTitle() !== 'Page Not Found' &&
      !['/error', '/login', '/logout'].includes(this.currentPath()),
  );

  /** Terug naar alle instanties samen; schermen per instantie vragen dan om een keuze. */
  switchToAll(): void {
    this.switchOpen.set(false);
    void this.router.navigate([], {
      queryParams: { member: ALL_MEMBERS },
      queryParamsHandling: 'merge',
    });
  }

  /** Wisselt alleen het doel: het huidige scherm laadt opnieuw met data van het andere member. */
  switchTo(member: ClusterMember): void {
    this.switchOpen.set(false);
    void this.router.navigate([], {
      queryParams: { member: this.cluster.key(member) },
      queryParamsHandling: 'merge',
    });
  }

  /** Precies één menu-item is actief: `/testing/ladybug` licht `/testing` niet ook op. */
  inSection(path: string): boolean {
    return this.activeItem() === path;
  }

  iconFor(path: string): string {
    return ICONS[path] ?? (sectionOf(path) || 'status');
  }

  ngOnInit(): void {
    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((event) => {
        this.openRoute(event.urlAfterRedirects);
        this.rememberVisit(event.urlAfterRedirects);
      });
    if (this.router.navigated) this.openRoute(this.router.url);
    // Ledenlijst verversen: nieuwe of verdwenen instanties verschijnen zonder herladen.
    const poll = setInterval(
      () => {
        if (this.cluster.active() && this.state() === 'ready')
          this.cluster.refreshMembers().subscribe(() => {
            // Het gekozen member verliet de cluster: een ander kiezen en dat melden.
            if (this.cluster.lost() && !this.cluster.selectedId()) {
              this.requestedMember = null;
              this.load();
            }
          });
      },
      this.settings.value('refresh.interval')() * 1000 || POLL_INTERVAL,
    );
    this.destroy.onDestroy(() => clearInterval(poll));
  }

  retry(): void {
    if (this.state() === 'ready') this.load();
    else this.openRoute(this.router.url);
  }

  skip(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
    main.scrollIntoView({ block: 'start' });
  }

  returnFromLogin(): void {
    const saved = sessionStorage.getItem(RETURN);
    const target =
      saved &&
      (/^\/(?:status|statistics|settings|logging|configurations|environment-variables|connections|testing|test-pipeline|test-service-listener|advanced)(?:[/?#]|$)/.test(
        saved,
      ) ||
        sectionOf(saved) === 'advanced' ||
        isStatistics(saved.split(/[?#]/)[0]) ||
        !!storageRoute(saved.split(/[?#]/)[0]))
        ? saved
        : '/status';
    // A document navigation lets the existing Frank authentication challenge the browser.
    window.location.assign(this.api.consoleBase + '?signin=1#' + target);
  }

  private openRoute(url: string): void {
    const path = url.split(/[?#]/)[0];
    const member = memberFromUrl(url);
    // Direct de sleutel zetten: routerLinks herberekenen hun href na deze NavigationEnd.
    const resolved = resolveMember(this.cluster.members(), member);
    if (resolved) memberParam.key = this.cluster.key(resolved);
    else if (member === ALL_MEMBERS && this.cluster.members().length > 1)
      memberParam.key = ALL_MEMBERS;
    const sameMember =
      !member ||
      !this.cluster.active() ||
      (member === ALL_MEMBERS
        ? this.cluster.aggregated()
        : !this.cluster.aggregated() && resolved?.id === this.cluster.selectedId());
    if (
      this.router.navigated &&
      path === this.currentPath() &&
      this.state() === 'ready' &&
      sameMember
    )
      return;
    this.requestedMember = member;
    this.pending?.unsubscribe();
    this.menuOpen.set(false);
    this.currentPath.set(path);
    if (path === '/login') {
      this.clear('login');
    } else if (path === '/logout') {
      this.logout();
    } else {
      this.load();
    }
  }

  private requestedMember: string | null = null;

  private load(): void {
    this.state.set('loading');
    this.switchOpen.set(false);
    this.pending = this.api
      .shell()
      .pipe(
        // Pas na het zetten van het sessiedoel tonen schermen data: die komt dan van het gekozen member.
        switchMap((shell) => this.cluster.sync(this.requestedMember).pipe(map(() => shell))),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe({
        next: ({ info, security, links }) => {
          sessionStorage.removeItem(RETURN);
          this.info.set(info);
          this.api.instanceName.set(info.instance?.name ?? '');
          this.api.stage.set(info['dtap.stage'] ?? '');
          const permissions = permittedLinks(security, links);
          if (this.cluster.active()) permissions.add(CLUSTER_PERMISSION);
          this.links.set(permissions);
          this.state.set('ready');
          this.afterSync();
          this.recentItems.use(info.userName ?? '');
          this.watchlist.use(info.userName ?? '');
          this.rememberVisit(this.router.url);
        },
        error: (error: HttpErrorResponse) => this.report(error),
      });
  }

  /** Recent bezochte pagina's en objecten voor het palet; alleen route en instantie. */
  private rememberVisit(url: string): void {
    if (this.state() !== 'ready') return;
    // In een cluster volgt nog een navigatie die `?member=` toevoegt; die telt.
    if (this.cluster.active() && !memberFromUrl(url)) return;
    this.recentItems.record(url);
  }

  /** URL bijwerken met de gekozen instantie, of `member=all` bij alle instanties samen. */
  private afterSync(): void {
    if (!this.cluster.active()) return;
    if (this.cluster.aggregated()) {
      if (this.requestedMember !== ALL_MEMBERS)
        void this.router.navigate([], {
          queryParams: { member: ALL_MEMBERS },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      return;
    }
    const selected = this.cluster.selected();
    if (selected && this.requestedMember !== this.cluster.key(selected))
      void this.router.navigate([], {
        queryParams: { member: this.cluster.key(selected) },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
  }

  private logout(): void {
    sessionStorage.removeItem(RETURN);
    this.clear('signing-out');
    this.pending = this.api
      .logout()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => void this.router.navigateByUrl('/login', { replaceUrl: true }),
        error: (error: HttpErrorResponse) => {
          if (error.status === 401) void this.router.navigateByUrl('/login', { replaceUrl: true });
          else this.report(error);
        },
      });
  }

  private report(error: HttpErrorResponse): void {
    if (error.status === 401) {
      sessionStorage.setItem(RETURN, this.router.url);
      this.incident.set('Your session has expired or you are not signed in yet.');
      this.clear('login');
      void this.router.navigateByUrl('/login', { replaceUrl: true });
    } else if (error.status === 403) {
      this.clear('forbidden');
    } else if ([0, 502, 503, 504].includes(error.status)) {
      this.clear('offline');
    } else {
      this.clear('error');
    }
  }

  private clear(state: Connection): void {
    this.aggregator.reset();
    this.info.set(null);
    this.links.set(new Set());
    this.state.set(state);
  }
}
