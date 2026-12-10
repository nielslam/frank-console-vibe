// Testing-sectie: pure helpers zonder Angular, zodat formulieren, rechten en beschikbaarheid
// los te testen zijn. Contracten volgen Frank 10.3.0 (`TestPipeline`, `TestServiceListener`,
// `LarvaServlet`, Ladybug) en de iframe-componenten van de bestaande console.

export type ToolId =
  'test-pipeline' | 'test-service-listener' | 'larva' | 'ladybug' | 'ladybug-legacy';

/** Hoe een tool in de nieuwe console terechtkomt. */
export type Integration = 'redesigned' | 'embedded';

export interface TestingTool {
  id: ToolId;
  title: string;
  /** Route in de nieuwe console. */
  path: string;
  integration: Integration;
  /** Eén zin: wat de tool doet. */
  summary: string;
  /** Waarom herontworpen of ingebed; zie ook docs/console-parity.md. */
  reason: string;
  /** Servletpad onder `/iaf/` voor ingebedde tools (met slash, zoals upstream). */
  servlet?: string;
  /** Application constant die de tool aanzet, zoals de bestaande console die leest. */
  flag?: string;
}

export const TESTING_TOOLS: readonly TestingTool[] = [
  {
    id: 'test-pipeline',
    title: 'Pipeline testen',
    path: '/test-pipeline',
    integration: 'redesigned',
    summary: 'Stuur een bericht rechtstreeks naar de pipeline van een adapter, zonder receiver.',
    reason:
      'Formulier op de console-API (POST /test-pipeline). Herontworpen met configuratie en adapter in de URL, bevestiging vooraf en een resultaat dat naar Status en Ladybug terugverwijst.',
  },
  {
    id: 'test-service-listener',
    title: 'ServiceListener testen',
    path: '/test-service-listener',
    integration: 'redesigned',
    summary: 'Roep een geregistreerde service aan alsof een externe aanvrager hem aanroept.',
    reason:
      'Formulier op de console-API (GET/POST /test-servicelistener). Herontworpen met de service in de URL en een aparte schrijfrechtcontrole.',
  },
  {
    id: 'larva',
    title: 'Larva',
    path: '/testing/larva',
    integration: 'embedded',
    servlet: 'larva/',
    flag: 'larva.enabled',
    summary: "Voer Larva-scenario's uit en bekijk de uitkomst per scenario en stap.",
    reason:
      "Eigen servlet met server-gerenderde HTML, eigen authenticatie (IbisTester) en scenario's op schijf. Er is geen API om op te bouwen, dus de console omkadert de servlet en biedt een pop-out.",
  },
  {
    id: 'ladybug',
    title: 'Ladybug',
    path: '/testing/ladybug',
    integration: 'embedded',
    servlet: 'ladybug/',
    summary: 'Bekijk, vergelijk en herhaal debugrapporten van verwerkte berichten.',
    reason:
      'Zelfstandige Angular-applicatie met eigen backend onder /iaf/ladybug/api. Omkadering behoudt alle report-, filter- en uitvoeropties; de console filtert op deze instantie zoals de bestaande console.',
  },
  {
    id: 'ladybug-legacy',
    title: 'Ladybug (legacy)',
    path: '/testing/ladybug-legacy',
    integration: 'embedded',
    servlet: 'testtool',
    flag: 'testtool.echo2.enabled',
    summary: 'De oude Echo2-weergave van Ladybug, alleen als die op deze instantie aanstaat.',
    reason:
      'Verouderde Echo2-servlet die alleen bestaat met testtool.echo2.enabled=true. Herontwerpen loont niet; omkadering houdt bestaande werkwijzen bereikbaar.',
  },
];

export function toolById(id: ToolId): TestingTool {
  return TESTING_TOOLS.find((tool) => tool.id === id)!;
}

/**
 * Adres van een ingebedde tool, relatief aan de host van de console. Ladybug filtert zoals de
 * bestaande console op de instantienaam (`filter-application`), behalve bij de lege naam `-`.
 */
export function servletUrl(consoleBase: string, tool: TestingTool, instance?: string): string {
  const root = consoleBase.replace(/gui\/$/, '');
  const url = root + (tool.servlet ?? '');
  if (tool.id === 'ladybug' && instance && instance !== '-')
    return url + '?filter-application=' + encodeURIComponent(instance);
  return url;
}

/** `true`/`false` volgens de application constant, `undefined` als de flag onbekend is. */
export function flagEnabled(tool: TestingTool, constants: Record<string, string> | null) {
  if (!tool.flag) return true;
  if (!constants || !(tool.flag in constants)) return undefined;
  return constants[tool.flag] === 'true';
}

export type Availability = 'checking' | 'available' | 'disabled' | 'denied' | 'missing' | 'offline';

/** Uitkomst van de HEAD-controle die de bestaande console ook doet vóór het iframe. */
export function availabilityFor(status: number): Availability {
  if (status >= 200 && status < 400) return 'available';
  if (status === 401 || status === 403) return 'denied';
  if (status === 404) return 'missing';
  return 'offline';
}

export const AVAILABILITY_TEXT: Record<Availability, string> = {
  checking: 'Controleren…',
  available: 'Beschikbaar',
  disabled: 'Uitgeschakeld op deze instantie',
  denied: 'Geen toegang voor jouw rol',
  missing: 'Niet aanwezig op deze instantie',
  offline: 'Niet bereikbaar',
};

export function availabilityTone(
  state: Availability,
): 'good' | 'warn' | 'error' | 'info' | 'neutral' {
  return (
    {
      available: 'good',
      disabled: 'neutral',
      denied: 'warn',
      missing: 'neutral',
      offline: 'error',
      checking: 'info',
    } as const
  )[state];
}

export interface SessionKey {
  key: string;
  value: string;
}

/** Zelfde regels als de bestaande console: geen lege namen of waarden en geen dubbele namen. */
export function sessionKeyProblem(keys: readonly SessionKey[]): string {
  const used = keys.filter((row) => row.key.trim() || row.value);
  if (used.some((row) => !row.key.trim() || !row.value))
    return 'Geef elke sessiesleutel een naam en een waarde.';
  const names = used.map((row) => row.key.trim());
  if (new Set(names).size !== names.length)
    return 'Sessiesleutels mogen niet dezelfde naam hebben.';
  return '';
}

export interface MessageInput {
  message: string;
  file: File | null;
  encoding: string;
}

export interface PipelineInput extends MessageInput {
  configuration: string;
  adapter: string;
  sessionKeys: readonly SessionKey[];
}

export interface ServiceInput extends MessageInput {
  service: string;
}

export type FieldErrors = Partial<
  Record<'configuration' | 'adapter' | 'service' | 'message' | 'sessionKeys', string>
>;

export function pipelineErrors(input: PipelineInput): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.configuration) errors.configuration = 'Kies een configuratie.';
  if (!input.adapter) errors.adapter = 'Kies een adapter.';
  const keys = sessionKeyProblem(input.sessionKeys);
  if (keys) errors.sessionKeys = keys;
  return errors;
}

export function serviceErrors(input: ServiceInput): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.service) errors.service = 'Kies een service.';
  // Frank weigert een lege aanroep met 400 "Neither a file nor a message was supplied".
  if (!input.file && !input.message) errors.message = 'Geef een bericht of kies een bestand.';
  return errors;
}

/** Bericht als bestandsdeel `message`: Frank 10.3.0 verwacht een MultipartFile, geen tekstveld. */
function appendMessage(form: FormData, input: MessageInput): void {
  const encoding = input.encoding.trim();
  if (encoding) form.append('encoding', encoding);
  if (input.file) {
    form.append('file', input.file, input.file.name);
  } else if (input.message) {
    const type = 'text/plain' + (encoding ? ';charset=' + encoding : '');
    form.append('message', new Blob([input.message], { type }), 'message');
  }
}

export function pipelineForm(input: PipelineInput): FormData {
  const form = new FormData();
  form.append('configuration', input.configuration);
  form.append('adapter', input.adapter);
  const keys = input.sessionKeys
    .filter((row) => row.key.trim())
    .map((row) => ({ key: row.key.trim(), value: row.value }));
  if (keys.length) form.append('sessionKeys', JSON.stringify(keys));
  // Pipeline accepteert ook een leeg bericht; de bestaande console stuurt dan een leeg deel.
  if (!input.file && !input.message) {
    const encoding = input.encoding.trim();
    if (encoding) form.append('encoding', encoding);
    form.append('message', new Blob([''], { type: 'text/plain' }), 'message');
  } else {
    appendMessage(form, input);
  }
  return form;
}

export function serviceForm(input: ServiceInput): FormData {
  const form = new FormData();
  form.append('service', input.service);
  appendMessage(form, input);
  return form;
}

export interface RunResult {
  state?: string;
  result?: string;
  /** Alleen bij Pipeline testen: het bericht zoals Frank het las (bij een bestand de inhoud). */
  message?: string | null;
}

export function stateTone(state: string | undefined): 'good' | 'error' | 'warn' {
  if (state === 'SUCCESS') return 'good';
  if (state === 'ERROR') return 'error';
  return 'warn';
}

export const STATE_TEXT: Record<string, string> = {
  SUCCESS: 'Geslaagd',
  ERROR: 'Mislukt',
};

/** Samenvatting van de invoer voor bevestiging en resultaat; nooit de inhoud zelf. */
export function inputSummary(input: MessageInput): string {
  if (input.file)
    return /\.zip$/i.test(input.file.name)
      ? `ZIP-bestand ${input.file.name}: elk bestand erin wordt apart verwerkt`
      : `Bestand ${input.file.name}`;
  if (!input.message) return 'Leeg bericht';
  return `Tekst · ${input.message.length} tekens`;
}

/** Een ZIP-run geeft per bestand `naam: STATUS` terug; de console toont dat als tabel. */
export function zipResults(result: string): Array<{ name: string; state: string }> | null {
  const lines = result.split('\n').filter(Boolean);
  if (!lines.length) return null;
  const rows = lines.map((line) => /^(.*): ([A-Z_]+)$/.exec(line));
  if (rows.some((row) => !row)) return null;
  return rows.map((row) => ({ name: row![1], state: row![2] }));
}
