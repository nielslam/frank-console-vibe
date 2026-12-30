import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  OnInit,
  Type,
  ViewContainerRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ConfigurationsApi } from './configurations-api';
import { ConfigurationInfo } from './configurations';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import type { XmlEditor } from './xml-editor';
import {
  FfButton,
  FfFormField,
  FfPageBanner,
  FfSegmentedControl,
  FfSelect,
  FfSkeleton,
} from '@frankframework/ui-angular';
import type { SelectOption } from '@frankframework/ui-angular';
import { Icon } from './wearefrank/icon';
import { PageHeader } from './wearefrank/page-header';

/** Regels van het adapterblok `<Adapter name="…">…</Adapter>` (1-gebaseerd, inclusief). */
export function adapterLines(lines: string[], adapter: string): [number, number] | null {
  if (!adapter) return null;
  const xml = lines.join('\n');
  // Scan whole tags so multiline attributes and quoted ">" characters do not end a tag early.
  const tags =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:"[^"]*"|'[^']*'|[^"'<>])*)>/g;
  const lineAt = (offset: number) => xml.slice(0, offset).split('\n').length;
  let start: number | undefined;
  let depth = 0;

  for (const tag of xml.matchAll(tags)) {
    const [, closing, name, attributes] = tag;
    if (name?.toLowerCase() !== 'adapter') continue;
    const selfClosing = attributes.endsWith('/');
    const end = tag.index + tag[0].length - 1;

    if (start === undefined) {
      if (closing) continue;
      const matchesName = Array.from(
        attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
      ).some(
        ([, key, doubleQuoted, singleQuoted]) =>
          key.toLowerCase() === 'name' &&
          (doubleQuoted ?? singleQuoted).toLowerCase() === adapter.toLowerCase(),
      );
      if (!matchesName) continue;
      start = lineAt(tag.index);
      if (selfClosing) return [start, lineAt(end)];
      depth = 1;
    } else if (closing) {
      if (--depth === 0) return [start, lineAt(end)];
    } else if (!selfClosing) {
      depth++;
    }
  }
  return start === undefined ? null : [start, start];
}

/** `/configurations` uit de bestaande console: geladen of oorspronkelijke XML, met `name`, `adapter` en `loaded=false`. */
@Component({
  selector: 'app-configuration-xml',
  imports: [
    FfButton,
    FfFormField,
    FfPageBanner,
    FfSegmentedControl,
    FfSelect,
    FfSkeleton,
    Icon,
    PageHeader,
    RouterLink,
  ],
  templateUrl: './configuration-xml.html',
  styleUrls: ['./configurations.css', './configuration-xml.css'],
})
export class ConfigurationXml implements OnInit {
  private readonly configurations = inject(ConfigurationsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  private readonly permissions = inject(FrankApi).permissions;
  private request?: Subscription;

  readonly names = signal<ConfigurationInfo[]>([]);
  readonly configurationOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'All configurations' },
    ...this.names().map((row) => ({ value: row.name, label: row.name })),
  ]);
  readonly viewOptions: SelectOption[] = [
    { value: 'loaded', label: 'Loaded' },
    { value: 'original', label: 'Original' },
  ];
  readonly name = signal('');
  readonly adapter = signal('');
  readonly loaded = signal(true);
  readonly xml = signal<string | null>(null);
  readonly error = signal('');
  readonly copied = signal('');
  readonly can = (permission: string) => this.permissions().has(permission);

  readonly highlight = computed(() =>
    adapterLines((this.xml() ?? '').split(/\r\n|\r|\n/), this.adapter()),
  );

  // Monaco wordt pas met deze route geladen (dynamische import, geen @defer-runtime in main);
  // lukt dat niet, dan toont de pagina de XML als platte tekst.
  private readonly viewerHost = viewChild('viewerHost', { read: ViewContainerRef });
  private readonly editorType = signal<Type<XmlEditor> | null>(null);
  readonly viewerFailed = signal(false);
  readonly viewerReady = computed(() => this.editorType() !== null);

  constructor() {
    import('./xml-editor').then(
      (module) => this.editorType.set(module.XmlEditor),
      () => this.viewerFailed.set(true),
    );
    effect((onCleanup) => {
      const host = this.viewerHost();
      const type = this.editorType();
      const xml = this.xml();
      if (!host || !type || xml === null) return;
      const ref = host.createComponent(type);
      ref.setInput('xml', xml);
      ref.setInput('highlight', this.highlight());
      ref.setInput(
        'label',
        'XML of ' +
          (this.name() || 'all configurations') +
          (this.loaded() ? ', loaded' : ', original'),
      );
      onCleanup(() => ref.destroy());
    });
  }

  ngOnInit(): void {
    this.configurations
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (rows) => this.names.set([...rows].sort((a, b) => a.name.localeCompare(b.name))),
      });
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe((params) => {
      this.name.set(params.get('name') ?? '');
      this.adapter.set(params.get('adapter') ?? '');
      this.loaded.set(params.get('loaded') !== 'false');
      this.load();
    });
  }

  choose(name: string): void {
    // Een andere configuratie wist de adaptermarkering, net als in de bestaande console.
    this.navigate({ name: name || null, adapter: null });
  }

  setLoaded(loaded: boolean): void {
    this.navigate({ loaded: loaded ? null : 'false' });
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.xml() ?? '');
      this.copied.set('XML copied to the clipboard.');
    } catch {
      this.copied.set('Copying failed; select the text manually.');
    }
  }

  private navigate(params: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: params,
      queryParamsHandling: 'merge',
    });
  }

  private load(): void {
    this.request?.unsubscribe();
    this.xml.set(null);
    this.error.set('');
    this.copied.set('');
    const name = this.name();
    if (!this.can(name ? 'getConfigurationByName' : 'getConfigurationXML')) {
      this.error.set('Your role may not view this configuration XML.');
      return;
    }
    this.request = this.configurations
      .xml(name, this.loaded())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (xml) => this.xml.set(xml ?? ''),
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Fetching the configuration XML')),
      });
  }
}
