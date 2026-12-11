// Pure schaal- en opmaakhulp voor de grafieken. Zonder Angular, zodat ze los te testen zijn.

export type ChartUnit = 'count' | 'ms' | 'bytes';

const LOCALE = 'en-GB';

/** Ronde bovengrens voor de as: 1, 2, 2,5 of 5 × 10ⁿ, nooit lager dan het maximum. */
export function niceMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}

/** Asstreepjes van 0 tot en met de ronde bovengrens, in `count` gelijke stappen. */
export function ticks(max: number, count = 2): number[] {
  const top = niceMax(max);
  return Array.from({ length: count + 1 }, (_, index) => (top / count) * index);
}

/** Positie in procenten (0–100) op een as met bovengrens `top`; buiten bereik wordt geklemd. */
export function share(value: number, top: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(top) || top <= 0) return 0;
  return Math.min(100, Math.max(0, (value / top) * 100));
}

/** Getal met Nederlandse scheidingstekens en de eenheid erbij. */
export function formatValue(value: number | null | undefined, unit: ChartUnit = 'count'): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (unit === 'ms') {
    if (Math.abs(value) >= 1000)
      return `${(value / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 2 })} s`;
    return `${value.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} ms`;
  }
  if (unit === 'bytes') {
    const units = ['B', 'kB', 'MB', 'GB'];
    let scaled = value;
    let index = 0;
    while (Math.abs(scaled) >= 1000 && index < units.length - 1) {
      scaled /= 1000;
      index++;
    }
    return `${scaled.toLocaleString(LOCALE, { maximumFractionDigits: index ? 1 : 0 })} ${units[index]}`;
  }
  return value.toLocaleString(LOCALE, { maximumFractionDigits: 0 });
}

/** Korte notatie voor tegels: 1284 → "1,284", 12900 → "12.9k", 4200000 → "4.2M". */
export function compact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000)
    return `${(value / 1_000_000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}M`;
  if (abs >= 10_000) return `${(value / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}k`;
  return value.toLocaleString(LOCALE, { maximumFractionDigits: 0 });
}

/** Asetiket zonder eenheid voor ms en aantallen; bytes houden hun eenheid. */
export function tickLabel(value: number, unit: ChartUnit): string {
  if (unit === 'bytes') return formatValue(value, unit);
  return Math.abs(value) < 10_000
    ? value.toLocaleString(LOCALE, { maximumFractionDigits: 1 })
    : compact(value);
}
