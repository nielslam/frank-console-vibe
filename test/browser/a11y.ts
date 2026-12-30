import { Page } from '@playwright/test';

// Lichte toegankelijkheidscontrole (#13) zonder extra afhankelijkheden. Toetst een deel van
// WCAG 2.2 AA dat automatisch vast te stellen is: taal, landmarks, koppen, toegankelijke namen,
// labels, unieke ID's, tekstcontrast (1.4.3) en doelgrootte van knoppen (2.5.8).
// Geen vervanging voor een handmatige toets; zie docs/pariteitsrapport.md.
export async function a11yViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const visible = (el: Element) => {
      const box = (el as HTMLElement).getBoundingClientRect();
      const style = getComputedStyle(el);
      // checkVisibility houdt ook rekening met de inhoud van een gesloten <details>.
      return (
        box.width > 0 &&
        box.height > 0 &&
        style.visibility !== 'hidden' &&
        el.checkVisibility({ contentVisibilityAuto: true }) &&
        !el.closest('[aria-hidden="true"],[inert]')
      );
    };
    const describe = (el: Element) => {
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''}> "${text}"`;
    };
    const nameOf = (el: Element): string => {
      const label = el.getAttribute('aria-label');
      if (label?.trim()) return label;
      const by = el.getAttribute('aria-labelledby');
      if (by)
        return by
          .split(' ')
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ');
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement
      ) {
        const labels = Array.from(el.labels ?? [])
          .map((l) => l.textContent ?? '')
          .join(' ');
        if (labels.trim()) return labels;
        if (el instanceof HTMLInputElement && ['submit', 'button', 'reset'].includes(el.type))
          return el.value;
        return el.getAttribute('title') ?? '';
      }
      const text = (el as HTMLElement).innerText ?? el.textContent ?? '';
      if (text.trim()) return text;
      const img = el.querySelector('img[alt]');
      if (img?.getAttribute('alt')) return img.getAttribute('alt')!;
      return el.getAttribute('title') ?? '';
    };

    if (!document.documentElement.lang) problems.push('html zonder lang');
    if (document.querySelectorAll('main').length !== 1)
      problems.push('niet precies één main-landmark');
    if (!Array.from(document.querySelectorAll('h1')).some(visible))
      problems.push('geen zichtbare h1');

    const ids = new Map<string, number>();
    document.querySelectorAll('[id]').forEach((el) => ids.set(el.id, (ids.get(el.id) ?? 0) + 1));
    for (const [id, count] of ids) if (count > 1 && id) problems.push(`dubbele id "${id}"`);

    document
      .querySelectorAll('img:not([alt])')
      .forEach((el) => visible(el) && problems.push('img zonder alt ' + describe(el)));

    const interactive =
      'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=option],[role=checkbox],[role=switch],[role=link]';
    document.querySelectorAll(interactive).forEach((el) => {
      if (
        !visible(el) &&
        !(el instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(el.type))
      )
        return;
      if (el.closest('[aria-hidden="true"]')) return;
      if (!nameOf(el).trim()) problems.push('geen toegankelijke naam ' + describe(el));
    });

    // 2.5.8 Target Size (Minimum): knoppen minstens 24×24 CSS-pixels. Uitzondering "equivalent":
    // data-target-equivalent wijst naar een besturingselement met dezelfde functie dat wel voldoet.
    document
      .querySelectorAll('button,[role=button],input[type=submit],input[type=button]')
      .forEach((el) => {
        if (!visible(el)) return;
        const equivalent = el.getAttribute('data-target-equivalent');
        if (equivalent && document.getElementById(equivalent)) return;
        const box = el.getBoundingClientRect();
        if (box.width < 24 || box.height < 24)
          problems.push(
            `doel kleiner dan 24px (${Math.round(box.width)}×${Math.round(box.height)}) ${describe(el)}`,
          );
      });

    // 1.4.3 Contrast (Minimum) voor elementen met eigen tekst.
    const parse = (value: string) => {
      const m = value.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1]
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return { r, g, b, a };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const ch = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
    };
    const background = (el: Element | null): { r: number; g: number; b: number } | null => {
      const layers: { r: number; g: number; b: number; a: number }[] = [];
      for (let node = el; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.backgroundImage !== 'none') return null;
        const color = parse(style.backgroundColor);
        if (color && color.a > 0) {
          layers.push(color);
          if (color.a >= 1) break;
        }
      }
      let result = { r: 255, g: 255, b: 255 };
      for (const layer of layers.reverse()) {
        result = {
          r: layer.r * layer.a + result.r * (1 - layer.a),
          g: layer.g * layer.a + result.g * (1 - layer.a),
          b: layer.b * layer.a + result.b * (1 - layer.a),
        };
      }
      return result;
    };
    const seen = new Set<string>();
    document.querySelectorAll('body *').forEach((el) => {
      if (!visible(el) || el.closest('svg,iframe,[disabled],[aria-disabled="true"]')) return;
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!own) return;
      const style = getComputedStyle(el);
      if (Number(style.opacity) < 1) return;
      const fg = parse(style.color);
      const bg = background(el);
      if (!fg || !bg) return;
      const blended = {
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
      };
      const [l1, l2] = [lum(blended), lum(bg)].sort((a, b) => b - a);
      const ratio = (l1 + 0.05) / (l2 + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) {
        const key = `${style.color}|${Math.round(ratio * 100)}`;
        if (!seen.has(key)) {
          seen.add(key);
          problems.push(`contrast ${ratio.toFixed(2)}:1 ${describe(el)}`);
        }
      }
    });
    return problems;
  });
}

/** 2.4.7 / 2.4.11: elk element dat focus krijgt via Tab heeft een zichtbare focusindicator. */
export async function focusWithoutIndicator(page: Page, steps = 20): Promise<string[]> {
  const problems: string[] = [];
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  for (let i = 0; i < steps; i++) {
    await page.keyboard.press('Tab');
    const result = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const style = getComputedStyle(el);
      const indicator =
        (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== 'none';
      return indicator
        ? ''
        : `<${el.tagName.toLowerCase()}> "${(el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 40)}"`;
    });
    if (result) problems.push(result);
  }
  return [...new Set(problems)];
}
