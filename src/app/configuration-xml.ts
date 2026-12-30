import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ConfigurationsApi } from './configurations-api';
import { ConfigurationInfo } from './configurations';
import { FrankApi } from './frank-api';
import { failureText } from './message-store-api';
import { Icon } from './wearefrank/icon';

/** Regels van het adapterblok `<Adapter name="…">…</Adapter>` (1-gebaseerd, inclusief). */
export function adapterLines(lines: string[], adapter: string): [number, number] | null {
  if (!adapter) return null;
  const quoted = adapter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const open = new RegExp(`<adapter\\b[^>]*\\bname=["']${quoted}["']`, 'i');
  const start = lines.findIndex((line) => open.test(line));
  if (start < 0) return null;
  for (let index = start; index < lines.length; index++)
    if (/<\/adapter\s*>|<adapter\b[^>]*\/>/i.test(lines[index])) return [start + 1, index + 1];
  return [start + 1, start + 1];
}

/** `/configurations` uit de bestaande console: geladen of oorspronkelijke XML, met `name`, `adapter` en `loaded=false`. */
@Component({
  selector: 'app-configuration-xml',
  imports: [Icon, RouterLink],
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
  readonly name = signal('');
  readonly adapter = signal('');
  readonly loaded = signal(true);
  readonly xml = signal<string | null>(null);
  readonly error = signal('');
  readonly copied = signal('');
  readonly can = (permission: string) => this.permissions().has(permission);

  readonly lines = computed(() => (this.xml() ?? '').split(/\r?\n/));
  readonly highlight = computed(() => adapterLines(this.lines(), this.adapter()));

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

  isHit(line: number): boolean {
    const range = this.highlight();
    return !!range && line >= range[0] && line <= range[1];
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.xml() ?? '');
      this.copied.set('XML gekopieerd naar het klembord.');
    } catch {
      this.copied.set('Kopiëren is niet gelukt; selecteer de tekst handmatig.');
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
      this.error.set('Je rol mag deze configuratie-XML niet bekijken.');
      return;
    }
    this.request = this.configurations
      .xml(name, this.loaded())
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (xml) => {
          this.xml.set(xml);
          const range = this.highlight();
          if (range)
            setTimeout(() =>
              document.getElementById('xml-line-' + range[0])?.scrollIntoView({ block: 'center' }),
            );
        },
        error: (error: HttpErrorResponse) =>
          this.error.set(failureText(error, 'Configuratie-XML ophalen')),
      });
  }
}
