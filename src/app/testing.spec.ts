import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { routes } from './app.routes';
import { destinationFor, sectionOf } from './app';
import { buildIndex, search } from './search-index';
import { TestingApi } from './testing-api';
import {
  TESTING_TOOLS,
  availabilityFor,
  flagEnabled,
  inputSummary,
  pipelineErrors,
  pipelineForm,
  serviceErrors,
  serviceForm,
  servletUrl,
  sessionKeyProblem,
  stateTone,
  toolById,
  zipResults,
} from './testing';

const base = { message: '', file: null, encoding: '' };

describe('testing tools', () => {
  it('routes every tool and records why it is redesigned or embedded', () => {
    const paths = routes.map((route) => '/' + route.path);
    for (const tool of TESTING_TOOLS) {
      expect(paths).toContain(tool.path);
      expect(tool.reason.length).toBeGreaterThan(40);
      expect(!!tool.servlet).toBe(tool.integration === 'embedded');
    }
    expect(TESTING_TOOLS.filter((t) => t.integration === 'redesigned').map((t) => t.id)).toEqual([
      'test-pipeline',
      'test-service-listener',
    ]);
  });

  it('builds servlet URLs under the console host, with the Ladybug instance filter', () => {
    expect(servletUrl('/iaf/gui/', toolById('larva'))).toBe('/iaf/larva/');
    expect(servletUrl('/frank/iaf/gui/', toolById('ladybug'), 'Frank & Co')).toBe(
      '/frank/iaf/ladybug/?filter-application=Frank%20%26%20Co',
    );
    expect(servletUrl('/iaf/gui/', toolById('ladybug'), '-')).toBe('/iaf/ladybug/');
    expect(servletUrl('/iaf/gui/', toolById('ladybug-legacy'))).toBe('/iaf/testtool');
  });

  it('reads the enable flags like the existing console and maps the HEAD probe', () => {
    expect(flagEnabled(toolById('larva'), { 'larva.enabled': 'true' })).toBe(true);
    expect(flagEnabled(toolById('larva'), { 'larva.enabled': 'false' })).toBe(false);
    expect(flagEnabled(toolById('ladybug-legacy'), {})).toBeUndefined();
    expect(flagEnabled(toolById('ladybug'), null)).toBe(true);
    expect([200, 302, 401, 403, 404, 0, 502].map(availabilityFor)).toEqual([
      'available',
      'available',
      'denied',
      'denied',
      'missing',
      'offline',
      'offline',
    ]);
  });

  it('validates session keys: complete pairs and unique names', () => {
    expect(sessionKeyProblem([])).toBe('');
    expect(sessionKeyProblem([{ key: '', value: '' }])).toBe('');
    expect(sessionKeyProblem([{ key: 'a', value: '' }])).toMatch(/naam en een waarde/);
    expect(
      sessionKeyProblem([
        { key: 'a', value: '1' },
        { key: ' a ', value: '2' },
      ]),
    ).toMatch(/dezelfde naam/);
  });

  it('requires configuration and adapter, and a message or file for a service', () => {
    expect(pipelineErrors({ ...base, configuration: '', adapter: '', sessionKeys: [] })).toEqual({
      configuration: 'Kies een configuratie.',
      adapter: 'Kies een adapter.',
    });
    expect(serviceErrors({ ...base, service: 'svc' })).toEqual({
      message: 'Geef een bericht of kies een bestand.',
    });
  });

  it('sends the message as a file part, with session keys as JSON, like Frank 10.3.0 expects', async () => {
    const form = pipelineForm({
      configuration: 'TestingDemo',
      adapter: 'GreetingEcho',
      message: '<person/>',
      file: null,
      encoding: 'ISO-8859-1',
      sessionKeys: [
        { key: 'kanaal', value: 'console' },
        { key: '', value: '' },
      ],
    });
    expect(form.get('configuration')).toBe('TestingDemo');
    expect(form.get('adapter')).toBe('GreetingEcho');
    expect(form.get('encoding')).toBe('ISO-8859-1');
    expect(JSON.parse(form.get('sessionKeys') as string)).toEqual([
      { key: 'kanaal', value: 'console' },
    ]);
    const message = form.get('message') as File;
    expect(message.type).toBe('text/plain;charset=iso-8859-1');
    expect(await message.text()).toBe('<person/>');
    expect(form.has('file')).toBe(false);
  });

  it('prefers a chosen file over the text and omits empty session keys', () => {
    const file = new File(['x'], 'cases.zip');
    const form = serviceForm({ service: 'urn:svc', message: 'ignored', file, encoding: '' });
    expect(form.get('service')).toBe('urn:svc');
    expect((form.get('file') as File).name).toBe('cases.zip');
    expect(form.has('message')).toBe(false);
    expect(form.has('encoding')).toBe(false);
    expect(
      pipelineForm({ ...base, configuration: 'C', adapter: 'A', sessionKeys: [] }).has(
        'sessionKeys',
      ),
    ).toBe(false);
  });

  it('summarises input without its content and parses ZIP results', () => {
    expect(inputSummary({ ...base, message: 'geheim' })).toBe('Tekst · 6 tekens');
    expect(inputSummary({ ...base, file: new File([''], 'a.ZIP') })).toMatch(/^ZIP-bestand a\.ZIP/);
    expect(inputSummary(base)).toBe('Leeg bericht');
    expect(zipResults('a.xml: SUCCESS\nb.xml: ERROR\n')).toEqual([
      { name: 'a.xml', state: 'SUCCESS' },
      { name: 'b.xml', state: 'ERROR' },
    ]);
    expect(zipResults('<xml/>')).toBeNull();
    expect([stateTone('SUCCESS'), stateTone('ERROR'), stateTone(undefined)]).toEqual([
      'good',
      'error',
      'warn',
    ]);
  });
});

describe('testing navigation and search', () => {
  const observer = new Set(['getAdapters', 'getServiceListeners']);
  const tester = new Set([...observer, 'testPipeLine', 'postServiceListener']);

  it('finds the old console names and hides Test a PipeLine without IbisTester', () => {
    expect(search(buildIndex({ permissions: tester }), 'test a pipeline')[0]).toMatchObject({
      url: '/test-pipeline',
      group: 'Geavanceerd',
    });
    expect(search(buildIndex({ permissions: observer }), 'test a pipeline')).toEqual([]);
    expect(search(buildIndex({ permissions: observer }), 'test a servicelistener')[0].url).toBe(
      '/test-service-listener',
    );
    expect(search(buildIndex({ permissions: observer }), 'larva')[0].url).toBe('/testing/larva');
    expect(search(buildIndex({ permissions: observer }), 'testing')[0]).toMatchObject({
      url: '/testing',
      group: "Pagina's",
    });
    expect(search(buildIndex({ permissions: new Set(['getAdapters']) }), 'ladybug')).toEqual([]);
  });

  it('keeps the old test paths in the Testen section and picks the specific destination', () => {
    expect(sectionOf('/test-pipeline')).toBe('testing');
    expect(sectionOf('/test-service-listener?service=x')).toBe('testing');
    expect(sectionOf('/testing/larva')).toBe('testing');
    expect(destinationFor('/testing/ladybug-legacy')?.title).toBe('Ladybug (legacy)');
    expect(destinationFor('/testing')?.title).toBe('Testen');
  });
});

describe('TestingApi', () => {
  let http: HttpTestingController;
  let api: TestingApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(TestingApi);
  });

  afterEach(() => http.verify());

  it('posts multipart forms to the 10.3.0 endpoints', () => {
    const form = new FormData();
    api.runPipeline(form).subscribe();
    const pipeline = http.expectOne((r) => r.url.endsWith('/iaf/api/test-pipeline'));
    expect(pipeline.request.method).toBe('POST');
    expect(pipeline.request.body).toBe(form);
    pipeline.flush({ state: 'SUCCESS', result: '<ok/>' });
    api.runServiceListener(form).subscribe();
    const service = http.expectOne((r) => r.url.endsWith('/iaf/api/test-servicelistener'));
    expect(service.request.method).toBe('POST');
    service.flush({ state: 'SUCCESS', result: '<ok/>' });
  });

  it('reads only names from adapters and services, sorted', () => {
    let adapters: unknown;
    api.adapters().subscribe((value) => (adapters = value));
    http
      .expectOne((r) => r.url.endsWith('/iaf/api/adapters'))
      .flush({
        'B/Zeta': { configuration: 'B', name: 'Zeta', messages: ['secret'] },
        'A/Alpha': { configuration: 'A', name: 'Alpha', description: 'Echo' },
      });
    expect(adapters).toEqual([
      { configuration: 'A', name: 'Alpha', description: 'Echo' },
      { configuration: 'B', name: 'Zeta', description: '' },
    ]);
    let services: unknown;
    api.serviceListeners().subscribe((value) => (services = value));
    http
      .expectOne((r) => r.url.endsWith('/iaf/api/test-servicelistener'))
      .flush({
        services: ['urn:b', 'a'],
      });
    expect(services).toEqual(['a', 'urn:b']);
  });

  it('probes a servlet with HEAD and reports the status, also on errors', () => {
    const statuses: number[] = [];
    api.probe('/iaf/larva/').subscribe((status) => statuses.push(status));
    const head = http.expectOne('/iaf/larva/');
    expect(head.request.method).toBe('HEAD');
    head.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(statuses).toEqual([401]);
  });

  it('takes the global application constants for the enable flags', () => {
    let constants: unknown;
    api.constants().subscribe((value) => (constants = value));
    http
      .expectOne((r) => r.url.endsWith('/iaf/api/environmentvariables'))
      .flush({
        'Application Constants': { Global: { 'larva.enabled': 'true' }, Other: {} },
      });
    expect(constants).toEqual({ 'larva.enabled': 'true' });
  });
});
