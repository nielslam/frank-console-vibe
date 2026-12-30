// Testing-sectie: pure helpers zonder Angular, zodat formulieren, rechten en beschikbaarheid
// los te testen zijn. Contracten volgen Frank 10.3.0 (`TestPipeline`, `TestServiceListener`,
// `LarvaServlet`, Ladybug) en de iframe-componenten van de bestaande console.

import { plural } from './plural';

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
    title: 'Test a PipeLine',
    path: '/test-pipeline',
    integration: 'redesigned',
    summary: 'Send a message directly to the pipeline of an adapter, bypassing the receiver.',
    reason:
      'Form on the console API (POST /test-pipeline). Redesigned with configuration and adapter in the URL, confirmation beforehand and a result that links back to Adapter Status and Ladybug.',
  },
  {
    id: 'test-service-listener',
    title: 'Test Service Listener',
    path: '/test-service-listener',
    integration: 'redesigned',
    summary: 'Call a registered service as if an external client calls it.',
    reason:
      'Form on the console API (GET/POST /test-servicelistener). Redesigned with the service in the URL and a separate write permission check.',
  },
  {
    id: 'larva',
    title: 'Larva',
    path: '/testing/larva',
    integration: 'embedded',
    servlet: 'larva/',
    flag: 'larva.enabled',
    summary: 'Run Larva scenarios and view the outcome per scenario and step.',
    reason:
      'Own servlet with server-rendered HTML, own authentication (IbisTester) and scenarios on disk. There is no API to build on, so the console frames the servlet and offers a pop-out.',
  },
  {
    id: 'ladybug',
    title: 'Ladybug',
    path: '/testing/ladybug',
    integration: 'embedded',
    servlet: 'ladybug/',
    summary: 'View, compare and rerun debug reports of processed messages.',
    reason:
      'Standalone Angular application with its own backend under /iaf/ladybug/api. Framing keeps all report, filter and run options; the console filters on this instance like the existing console.',
  },
  {
    id: 'ladybug-legacy',
    title: 'Ladybug (legacy)',
    path: '/testing/ladybug-legacy',
    integration: 'embedded',
    servlet: 'testtool',
    flag: 'testtool.echo2.enabled',
    summary: 'The old Echo2 view of Ladybug, only when it is enabled on this instance.',
    reason:
      'Outdated Echo2 servlet that only exists with testtool.echo2.enabled=true. A redesign does not pay off; framing keeps existing workflows reachable.',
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
  checking: 'Checking…',
  available: 'Available',
  disabled: 'Disabled on this instance',
  denied: 'No access for your role',
  missing: 'Not present on this instance',
  offline: 'Not reachable',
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
    return 'Give every session key a name and a value.';
  const names = used.map((row) => row.key.trim());
  if (new Set(names).size !== names.length)
    return 'Session keys must not have the same name.';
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
  if (!input.configuration) errors.configuration = 'Choose a configuration.';
  if (!input.adapter) errors.adapter = 'Choose an adapter.';
  const keys = sessionKeyProblem(input.sessionKeys);
  if (keys) errors.sessionKeys = keys;
  return errors;
}

export function serviceErrors(input: ServiceInput): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.service) errors.service = 'Choose a service.';
  // Frank weigert een lege aanroep met 400 "Neither a file nor a message was supplied".
  if (!input.file && !input.message) errors.message = 'Enter a message or choose a file.';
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
  SUCCESS: 'Succeeded',
  ERROR: 'Failed',
};

/** Samenvatting van de invoer voor bevestiging en resultaat; nooit de inhoud zelf. */
export function inputSummary(input: MessageInput): string {
  if (input.file)
    return /\.zip$/i.test(input.file.name)
      ? `ZIP file ${input.file.name}: each file in it is processed separately`
      : `File ${input.file.name}`;
  if (!input.message) return 'Empty message';
  return `Text · ${plural(input.message.length, 'character')}`;
}

/** Een ZIP-run geeft per bestand `naam: STATUS` terug; de console toont dat als tabel. */
export function zipResults(result: string): Array<{ name: string; state: string }> | null {
  const lines = result.split('\n').filter(Boolean);
  if (!lines.length) return null;
  const rows = lines.map((line) => /^(.*): ([A-Z_]+)$/.exec(line));
  if (rows.some((row) => !row)) return null;
  return rows.map((row) => ({ name: row![1], state: row![2] }));
}
