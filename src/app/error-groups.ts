// Fouten groeperen: de foutreden (`comment` uit de lijst-API van Frank 10.3.0) wordt genormaliseerd
// tot een stabiele handtekening, zodat berichten met dezelfde oorzaak samen te behandelen zijn.
// Zonder Angular, zodat normalisatie en groepering los te testen zijn.

import { StoredMessage } from './message-store';

/** Bovengrens voor 'Load all': zoveel berichten haalt de lijst hooguit op om te groeperen. */
export const GROUP_LOAD_LIMIT = 1000;
/** Paginagrootte per verzoek bij 'Load all'; de grootste die de console ook zelf gebruikt. */
export const GROUP_PAGE_SIZE = 100;
const REASON_LIMIT = 240;
export const NO_REASON = '(no error text)';

type Rule = [RegExp, string];

// Volgorde is belangrijk: eerst grote blokken (payload), dan specifieke patronen, als laatste getallen.
const RULES: Rule[] = [
  // Ingebedde XML (Frank citeert vaak de payload): tot en met de laatste '>' van het blok.
  [/<(?:[?!]|[A-Za-z][\w.:-]*[\s>/])[\s\S]*>/g, '\u0000xml\u0001'],
  // Afgebroken XML zonder sluitende '>'.
  [/<[?!A-Za-z][^>]*$/g, '\u0000xml\u0001'],
  // Afgekapte rest direct na een XML-blok (bijv. `</line>SYN` aan het eind).
  [/(\u0000xml\u0001)[^\s<>]+/g, '$1'],
  // Ingebedde JSON-objecten of -arrays met inhoud.
  [/\{\s*"[\s\S]*\}/g, '\u0000json\u0001'],
  [/\[\s*\{[\s\S]*\}\s*\]/g, '\u0000json\u0001'],
  // URL's (inclusief jdbc:, http:, amqp:, ...).
  [/\b[a-z][a-z0-9+.-]*:(?:[a-z0-9+.-]+:)*\/\/[^\s'"<>)\]]+/gi, '\u0000url\u0001'],
  // Tijdstempels.
  [
    /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g,
    '\u0000time\u0001',
  ],
  [/\b\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g, '\u0000time\u0001'],
  [
    /\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2} \u0000time\u0001(?: [A-Z]{2,5})? \d{4}\b/g,
    '\u0000time\u0001',
  ],
  // UUID's.
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '\u0000uuid\u0001'],
  // Waarden tussen aanhalingstekens.
  [/"[^"]*"/g, '\u0000value\u0001'],
  [/(^|[\s(=:[,])'[^']*'/g, '$1\u0000value\u0001'],
  [/`[^`]*`/g, '\u0000value\u0001'],
  // E-mailadressen.
  [/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, '\u0000email\u0001'],
  // Host en poort: IPv4, hostnaam met punt of localhost, met of zonder poort.
  [/\b(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}\b/g, '\u0000host\u0001:\u0000port\u0001'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '\u0000host\u0001'],
  [/\b(?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)+):\d{1,5}\b/gi, '\u0000host\u0001:\u0000port\u0001'],
  [
    /\b(?:[a-z0-9-]+\.)+(?:com|net|org|nl|local|internal|io|eu|be|de)(?![.\w-])/gi,
    '\u0000host\u0001',
  ],
  [/\bport\s+\d{1,5}\b/gi, 'port \u0000port\u0001'],
  // Bestandspaden (Unix en Windows).
  [/(?:\b[A-Za-z]:)?(?:[\\/][\w.$~-]+){2,}[\\/]?/g, '\u0000path\u0001'],
  [/\b[A-Za-z]:\\[^\s'"]*/g, '\u0000path\u0001'],
  // Hexadecimale waarden en lange hexreeksen.
  [/\b0x[0-9a-f]+\b/gi, '\u0000id\u0001'],
  [/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{12,}\b/gi, '\u0000id\u0001'],
  // ID's: tokens met letters én cijfers, minstens 8 tekens. Foutcodes als ORA-00942 blijven staan.
  [
    /(?<![\w-])(?![A-Z]{2,6}-\d{2,6}(?![\w-]))(?=[\w.-]*\d)(?=[\w.-]*[A-Za-z])[A-Za-z0-9][\w.-]{7,}(?<![.-])(?![\w-])/g,
    '\u0000id\u0001',
  ],
  // Getallen, behalve HTTP-statuscodes (500 en 404 zijn verschillende fouten).
  [
    /(?<!(?:HTTP(?:\/\d(?:\.\d)?)?|status(?: code)?|statusCode|code)[\s:=]*)(?<![\w\u0000-])-?\d+(?:[.,]\d+)*(?![\w])/gi,
    '\u0000n\u0001',
  ],
];

/** Normaliseert een foutreden: variabele delen worden plaatshouders als `<host>` en `<n>`. */
export function normaliseReason(text: string | null | undefined): string {
  let value = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return NO_REASON;
  for (const [pattern, replacement] of RULES) value = value.replace(pattern, replacement);
  value = value
    // Herhaalde plaatshouders (`<n>, <n>, <n>`) samenvoegen.
    .replace(/(\u0000(\w+)\u0001)(?:[\s,;.-]*\u0000\2\u0001)+/g, '$1')
    .replace(/\u0000(\w+)\u0001/g, '<$1>')
    .replace(/\s+/g, ' ')
    .trim();
  return value.length > REASON_LIMIT ? value.slice(0, REASON_LIMIT - 1) + '…' : value;
}

/** Korte, stabiele hash (FNV-1a, 32 bit) van de handtekening voor in de URL; nooit de tekst zelf. */
export function signatureHash(signature: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < signature.length; i++) {
    hash ^= signature.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export interface ErrorGroup {
  /** Genormaliseerde reden. */
  reason: string;
  hash: string;
  count: number;
  ids: string[];
  messages: StoredMessage[];
  firstSeen?: number;
  lastSeen?: number;
  /** Eén echte foutreden uit de groep, ter illustratie. */
  sample: string;
}

/** Groepeert berichten op genormaliseerde reden; grootste groep eerst, bij gelijkspel recentste. */
export function groupMessages(messages: readonly StoredMessage[]): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const message of messages) {
    const reason = normaliseReason(message.comment);
    let group = groups.get(reason);
    if (!group) {
      group = {
        reason,
        hash: signatureHash(reason),
        count: 0,
        ids: [],
        messages: [],
        sample: (message.comment ?? '').replace(/\s+/g, ' ').trim(),
      };
      groups.set(reason, group);
    }
    group.count++;
    group.ids.push(message.id);
    group.messages.push(message);
    const at = message.insertDate;
    if (typeof at === 'number') {
      if (group.firstSeen === undefined || at < group.firstSeen) group.firstSeen = at;
      if (group.lastSeen === undefined || at > group.lastSeen) group.lastSeen = at;
    }
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.count - a.count ||
      (b.lastSeen ?? 0) - (a.lastSeen ?? 0) ||
      a.reason.localeCompare(b.reason),
  );
}

/** Ontdubbelt berichten op ID (pagina's kunnen verschuiven tijdens het laden). */
export function uniqueMessages(messages: readonly StoredMessage[]): StoredMessage[] {
  const seen = new Set<string>();
  return messages.filter((m) => !seen.has(m.id) && (seen.add(m.id), true));
}
