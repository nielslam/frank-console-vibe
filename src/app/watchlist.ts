import { Injectable, signal } from '@angular/core';

// Volglijst: vastgepinde adapters per gebruiker, plus een doorvoerreeks die de console zelf
// opbouwt. Frank 10.3 kent geen tijdreeksen (de 'hourly'-statistiek is per uur van de dag sinds
// de start), dus bemonsteren we bij elke verversing de tellers en rekenen we verschillen uit.

/** Wat in localStorage staat: alleen configuratie, adapternaam en instantie. */
export interface Pin {
  configuration: string;
  adapter: string;
  /** `?member=`-sleutel, `all` (alle instanties) of leeg (geen cluster). */
  instance: string;
}

export const WATCHLIST_KEY = 'frank-console:watchlist';
export const WATCHLIST_LIMIT = 20;

export function pinId(pin: Pin): string {
  return `${pin.instance}|${pin.configuration}/${pin.adapter}`;
}

export function samePin(a: Pin, b: Pin): boolean {
  return pinId(a) === pinId(b);
}

/** Leest de opgeslagen lijst defensief: onbekende velden en kapotte JSON vallen weg. */
export function parsePins(raw: string | null): Pin[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const pins: Pin[] = [];
    for (const item of value as Array<Record<string, unknown>>) {
      if (
        item &&
        typeof item['configuration'] === 'string' &&
        typeof item['adapter'] === 'string' &&
        item['configuration'] &&
        item['adapter'] &&
        (item['instance'] === undefined || typeof item['instance'] === 'string')
      ) {
        const pin = {
          configuration: item['configuration'],
          adapter: item['adapter'],
          instance: (item['instance'] as string | undefined) ?? '',
        };
        if (!pins.some((p) => samePin(p, pin))) pins.push(pin);
      }
    }
    return pins.slice(0, WATCHLIST_LIMIT);
  } catch {
    return [];
  }
}

/** Zet aan of uit; nieuwe pins komen bovenaan, de lijst blijft begrensd. */
export function togglePin(pins: readonly Pin[], pin: Pin): Pin[] {
  if (pins.some((p) => samePin(p, pin))) return pins.filter((p) => !samePin(p, pin));
  return [pin, ...pins].slice(0, WATCHLIST_LIMIT);
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Pins per viewer; zonder (of met geblokkeerde) opslag alleen voor deze sessie. */
@Injectable({ providedIn: 'root' })
export class Watchlist {
  private readonly storage: Storage | null = Watchlist.openStorage();
  private viewer = '';
  readonly pins = signal<Pin[]>([]);

  private static openStorage(): Storage | null {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  private get key(): string {
    return WATCHLIST_KEY + ':' + encodeURIComponent(this.viewer || 'anonymous');
  }

  use(viewer: string): void {
    if (viewer === this.viewer && this.pins().length) return;
    this.viewer = viewer;
    try {
      this.pins.set(parsePins(this.storage?.getItem(this.key) ?? null));
    } catch {
      this.pins.set([]);
    }
  }

  isPinned(pin: Pin): boolean {
    return this.pins().some((p) => samePin(p, pin));
  }

  /** Geeft terug of de adapter nu vastgepind is. */
  toggle(pin: Pin): boolean {
    this.pins.set(togglePin(this.pins(), pin));
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.pins()));
    } catch {
      // Opslag vol of geblokkeerd: de lijst blijft voor deze sessie bestaan.
    }
    return this.isPinned(pin);
  }

  /** Doorvoer leeft alleen in het geheugen, zolang de console open is. */
  private readonly tracker = new ThroughputTracker();
  private readonly sampledAt = new Map<string, number>();
  /** Verhoogd na elke meting, zodat afgeleide weergaven opnieuw rekenen. */
  readonly sampled = signal(0);

  /** Eén meetronde; dezelfde verversing (zelfde tijdstip) telt maar één keer. */
  sample(
    rounds: ReadonlyArray<{ id: string; counters: Counter[] }>,
    t: number,
    maxGap: number,
  ): void {
    let changed = false;
    for (const { id, counters } of rounds) {
      if ((this.sampledAt.get(id) ?? -Infinity) >= t) continue;
      this.sampledAt.set(id, t);
      this.tracker.record(id, t, counters, maxGap);
      changed = true;
    }
    const keep = new Set(this.pins().map(pinId));
    this.tracker.forget(keep);
    for (const id of [...this.sampledAt.keys()]) if (!keep.has(id)) this.sampledAt.delete(id);
    if (changed) this.sampled.update((n) => n + 1);
  }

  points(id: string): ThroughputPoint[] {
    return this.tracker.points(id);
  }
}

// ---- Doorvoer ----

/** Tellerstand van één instantie op één moment. */
export interface Counter {
  instance: string;
  processed: number;
  errors: number;
}

export interface ThroughputPoint {
  /** Einde van het interval (ms). */
  t: number;
  /** Verwerkt per minuut, opgeteld over de instanties met een meting. */
  perMinute: number;
  errorsPerMinute: number;
  perInstance: Array<{ instance: string; perMinute: number }>;
  /** Een teller liep terug (herstart): het interval telt vanaf nul. */
  reset: boolean;
}

/** Een interval tussen twee standen; null als er niets zinnigs te zeggen valt. */
export function delta(
  previous: { t: number; processed: number; errors: number },
  current: { t: number; processed: number; errors: number },
): { perMinute: number; errorsPerMinute: number; reset: boolean } | null {
  const minutes = (current.t - previous.t) / 60_000;
  if (!(minutes > 0)) return null;
  // Teller lager dan de vorige: de adapter is herstart en telt opnieuw vanaf nul.
  const reset = current.processed < previous.processed || current.errors < previous.errors;
  const processed = reset ? current.processed : current.processed - previous.processed;
  const errors = reset ? current.errors : current.errors - previous.errors;
  return { perMinute: processed / minutes, errorsPerMinute: errors / minutes, reset };
}

/** Begrensde ringbuffer: oudste eruit zodra hij vol is. */
export class Ring<T> {
  private readonly items: T[] = [];
  constructor(readonly capacity: number) {}
  push(item: T): void {
    this.items.push(item);
    if (this.items.length > this.capacity) this.items.splice(0, this.items.length - this.capacity);
  }
  dropWhile(test: (item: T) => boolean): void {
    while (this.items.length && test(this.items[0])) this.items.shift();
  }
  toArray(): T[] {
    return [...this.items];
  }
  get length(): number {
    return this.items.length;
  }
}

export const WINDOW_MS = 30 * 60_000;

/**
 * Houdt per pin de laatste stand per instantie bij en maakt er punten van. Instanties zonder
 * meting in een ronde tellen niet mee; een gat langer dan `maxGap` levert geen punt op (de stand
 * wordt wel bijgewerkt). Alle instanties van één pin worden opgeteld.
 */
export class ThroughputTracker {
  private readonly last = new Map<string, { t: number; processed: number; errors: number }>();
  private readonly series = new Map<string, Ring<ThroughputPoint>>();
  private readonly samples = new Map<string, number>();

  constructor(
    private readonly capacity = 240,
    private readonly window = WINDOW_MS,
  ) {}

  record(id: string, t: number, counters: readonly Counter[], maxGap = Infinity): void {
    if (!counters.length) return;
    this.samples.set(id, (this.samples.get(id) ?? 0) + 1);
    const parts: Array<{ instance: string; perMinute: number; errorsPerMinute: number }> = [];
    let reset = false;
    for (const counter of counters) {
      const key = id + '#' + counter.instance;
      const previous = this.last.get(key);
      const current = { t, processed: counter.processed, errors: counter.errors };
      this.last.set(key, current);
      if (!previous || t - previous.t > maxGap) continue;
      const change = delta(previous, current);
      if (!change) continue;
      reset ||= change.reset;
      parts.push({ instance: counter.instance, ...change });
    }
    if (!parts.length) return;
    let ring = this.series.get(id);
    if (!ring) this.series.set(id, (ring = new Ring(this.capacity)));
    ring.push({
      t,
      perMinute: parts.reduce((sum, p) => sum + p.perMinute, 0),
      errorsPerMinute: parts.reduce((sum, p) => sum + p.errorsPerMinute, 0),
      perInstance: parts.map((p) => ({ instance: p.instance, perMinute: p.perMinute })),
      reset,
    });
    ring.dropWhile((point) => point.t < t - this.window);
  }

  points(id: string): ThroughputPoint[] {
    return this.series.get(id)?.toArray() ?? [];
  }

  sampleCount(id: string): number {
    return this.samples.get(id) ?? 0;
  }

  forget(keep: ReadonlySet<string>): void {
    for (const id of [...this.series.keys()]) if (!keep.has(id)) this.series.delete(id);
    for (const id of [...this.samples.keys()]) if (!keep.has(id)) this.samples.delete(id);
    for (const key of [...this.last.keys()])
      if (!keep.has(key.slice(0, key.lastIndexOf('#')))) this.last.delete(key);
  }
}

export function rate(value: number): string {
  return value < 10 && value % 1 ? value.toFixed(1) : Math.round(value).toLocaleString('en-GB');
}

/** Toegankelijke samenvatting van de sparkline. */
export function throughputSummary(points: readonly ThroughputPoint[], minutes = 30): string {
  if (!points.length) return 'Throughput: collecting samples';
  const values = points.map((p) => p.perMinute);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const now = values[values.length - 1];
  return `Throughput last ${minutes} min: ${rate(min)}–${rate(max)} per minute, now ${rate(now)}`;
}

/** SVG-pad voor de sparkline (0..width × 0..height, y omlaag). */
export function sparkPath(
  points: readonly ThroughputPoint[],
  width: number,
  height: number,
  span = WINDOW_MS,
): { line: string; x: number; y: number } | null {
  if (points.length < 2) return null;
  const end = points[points.length - 1].t;
  const start = Math.max(points[0].t, end - span);
  const max = Math.max(1, ...points.map((p) => p.perMinute));
  const x = (t: number) => (end === start ? width : ((t - start) / (end - start)) * width);
  const y = (v: number) => height - 1 - (v / max) * (height - 2);
  const coords = points.map((p) => [x(p.t), y(p.perMinute)] as const);
  return {
    line: coords.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(''),
    x: coords[coords.length - 1][0],
    y: coords[coords.length - 1][1],
  };
}
