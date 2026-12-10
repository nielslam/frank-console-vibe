import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { destinationFor, isLogFile } from './app';
import { validLoggerName } from './log-add';
import {
  LogEntry,
  baseName,
  filterConnections,
  filterEntries,
  formatBytes,
  joinPath,
  levelOf,
  mentions,
  pathCrumbs,
  settingsChanges,
  sortEntries,
  toProperties,
  viewLines,
} from './logging';
import { LoggingApi } from './logging-api';
import { buildIndex, search } from './search-index';

const entries: LogEntry[] = [
  { name: 'b.log', path: '/logs/b.log', type: 'file', lastModified: 3, size: 10 },
  { name: '..', path: '/', type: 'directory', lastModified: 0 },
  { name: 'archive', path: '/logs/archive', type: 'directory', lastModified: 1 },
  { name: 'a.log', path: '/logs/a.log', type: 'file', lastModified: 5, size: 99 },
  { name: 'a.log.10', path: '/logs/a.log.10', type: 'file', lastModified: 2, size: 1 },
  { name: 'a.log.2', path: '/logs/a.log.2', type: 'file', lastModified: 4, size: 5 },
];

const LOG = [
  '2026-12-10 10:00:00,000 INFO  adapter [PaymentEcho] started',
  '2026-12-10 10:00:01,000 DEBUG detail',
  '2026-12-10 10:00:02,000 ERROR adapter [OrderProcessor] failed',
  'java.lang.IllegalStateException: boom',
  '\tat org.example.Thing(Thing.java:1)',
  '2026-12-10 10:00:03,000 WARN  configuration [MessagesDemo] slow',
  '',
].join('\n');

describe('log browser helpers', () => {
  it('keeps .. first, directories next and sorts names numerically', () => {
    expect(sortEntries(entries, 'name', false).map((e) => e.name)).toEqual([
      '..',
      'archive',
      'a.log',
      'a.log.2',
      'a.log.10',
      'b.log',
    ]);
    expect(
      sortEntries(entries, 'lastModified', true)
        .map((e) => e.name)
        .slice(2, 4),
    ).toEqual(['a.log', 'a.log.2']);
    expect(filterEntries(entries, 'B.LOG').map((e) => e.name)).toEqual(['b.log', '..']);
  });

  it('turns a path into crumbs and joins directory and file like the existing console', () => {
    expect(pathCrumbs('/usr/local/tomcat/logs')).toEqual([
      { label: 'usr', path: '/usr' },
      { label: 'local', path: '/usr/local' },
      { label: 'tomcat', path: '/usr/local/tomcat' },
      { label: 'logs', path: '/usr/local/tomcat/logs' },
    ]);
    expect(pathCrumbs('C:\\frank\\logs').map((c) => c.path)).toEqual([
      'C:\\',
      'C:\\frank',
      'C:\\frank\\logs',
    ]);
    expect(joinPath('/usr/local/tomcat/logs/', 'x.log')).toBe('/usr/local/tomcat/logs/x.log');
    expect(joinPath('C:\\logs', 'x.log')).toBe('C:\\logs\\x.log');
    expect(baseName('/a/b/c.log')).toBe('c.log');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1_630_429)).toBe('1,6 MiB');
  });
});

describe('log file view', () => {
  it('recognises Frank log levels, also in pipe layouts', () => {
    expect(levelOf('x |ERROR|(org.x) boom')).toBe('ERROR');
    expect(levelOf('[2026] WARNING something')).toBe('WARN');
    expect(levelOf('plain text without level')).toBeNull();
  });

  it('filters by minimum level, lets stack traces inherit and keeps the tail', () => {
    const errors = viewLines(LOG, '', 'ERROR', 100);
    expect(errors.lines.map((l) => l.number)).toEqual([3, 4, 5]);
    expect(errors).toMatchObject({ matched: 3, total: 6, before: 0, after: 0 });
    const tail = viewLines(LOG, '', '', 2);
    expect(tail.lines.map((l) => l.number)).toEqual([5, 6]);
    expect(tail.before).toBe(4);
    expect(viewLines(LOG, 'adapter', '', 100).matched).toBe(2);
  });

  it('shows a window around a chosen line outside the tail', () => {
    const view = viewLines(LOG, '', '', 2, 2);
    expect(view.lines.map((l) => l.number)).toEqual([1, 2]);
    expect(view.after).toBe(4);
  });

  it('finds known adapters and configurations mentioned in the visible lines', () => {
    const lines = viewLines(LOG, '', '', 100).lines;
    expect(mentions(lines, ['PaymentEcho', 'InvoiceSeeder', 'MessagesDemo', 'X'])).toEqual([
      'PaymentEcho',
      'MessagesDemo',
    ]);
  });
});

describe('settings, environment and connections', () => {
  it('lists only changed settings for the confirmation', () => {
    const before = {
      errorLevels: [],
      loglevel: 'INFO',
      logIntermediaryResults: true,
      enableDebugger: true,
      maxMessageLength: -1,
    };
    expect(settingsChanges(before, { ...before })).toEqual([]);
    expect(
      settingsChanges(before, { ...before, loglevel: 'DEBUG', maxMessageLength: 500 }),
    ).toEqual([
      { label: 'Root-logniveau', from: 'INFO', to: 'DEBUG' },
      { label: 'Maximale berichtlengte', from: 'onbeperkt (-1)', to: '500 tekens' },
    ]);
  });

  it('validates logger names', () => {
    expect(validLoggerName('org.frankframework.http')).toBe(true);
    expect(validLoggerName('Klasse')).toBe(true);
    expect(validLoggerName('org..x')).toBe(false);
    expect(validLoggerName('org.x; drop')).toBe(false);
  });

  it('filters properties on name and value and sorts them', () => {
    const rows = toProperties({ b: 'een', a: 'twee', 'c.password': '*****' }, 'ee');
    expect(rows.map((r) => r.key)).toEqual(['a', 'b']);
  });

  it('filters connections on direction, domain and text', () => {
    const rows = [
      {
        domain: 'JDBC',
        destination: 'jdbc:h2',
        adapterName: 'A',
        componentName: 'q',
        direction: 'Outbound',
      },
      {
        domain: 'HTTP',
        destination: '/api',
        adapterName: 'B',
        componentName: 'l',
        direction: 'Inbound',
      },
    ];
    expect(filterConnections(rows, '', 'Inbound', '').map((r) => r.adapterName)).toEqual(['B']);
    expect(filterConnections(rows, 'h2', '', '').map((r) => r.adapterName)).toEqual(['A']);
    expect(filterConnections(rows, '', '', 'HTTP').map((r) => r.adapterName)).toEqual(['B']);
  });
});

describe('routes and search for logging', () => {
  it('separates a log file from the settings subpaths', () => {
    expect(isLogFile('/logging/%2Fusr%2Flocal%2Ftomcat%2Flogs/x.log')).toBe(true);
    expect(isLogFile('/logging/settings/add')).toBe(false);
    expect(isLogFile('/logging/settings')).toBe(false);
    expect(destinationFor('/logging/settings/add')?.title).toBe('Logger toevoegen');
    expect(destinationFor('/logging/settings')?.title).toBe('Loginstellingen');
    expect(destinationFor('/logging/%2Fx')?.title).toBe('Logging');
  });

  it('finds the runtime screens by their old names, under Geavanceerd and only with the right', () => {
    const permissions = new Set([
      'getLogDirectory',
      'getLogDefinitions',
      'getEnvironmentVariables',
      'getConnections',
    ]);
    const index = buildIndex({ permissions });
    expect(search(index, 'Log Settings')[0]).toMatchObject({
      url: '/logging/settings',
      group: 'Geavanceerd',
    });
    expect(search(index, 'Environment Variables')[0].url).toBe('/environment-variables');
    expect(search(index, 'Connection Overview')[0].url).toBe('/connections');
    expect(search(index, 'Add Logger')).toEqual([]);
    expect(
      search(buildIndex({ permissions: new Set(['getLogDirectory']) }), 'environment'),
    ).toEqual([]);
  });

  it('offers Loginstellingen with either read right, like the route gate', () => {
    const only = (right: string) => buildIndex({ permissions: new Set([right]) });
    expect(search(only('getLogConfiguration'), 'Log Settings')[0]?.url).toBe('/logging/settings');
    expect(search(only('getLogDefinitions'), 'Log Settings')[0]?.url).toBe('/logging/settings');
    expect(search(only('getLogDirectory'), 'Log Settings').map((e) => e.url)).not.toContain(
      '/logging/settings',
    );
  });
});

describe('logging API contracts', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }),
  );

  it('encodes file paths itself and sends the 10.3.0 bodies', () => {
    const api = TestBed.inject(LoggingApi);
    const http = TestBed.inject(HttpTestingController);
    expect(api.fileUrl('/logs/a+b.log', 'text/plain')).toMatch(
      /file-viewer\?file=%2Flogs%2Fa%2Bb\.log&accept=text%2Fplain$/,
    );
    api.fileText('/logs/a+b.log').subscribe();
    const file = http.expectOne((request) => request.url.includes('file-viewer'));
    expect(file.request.urlWithParams).toContain('file=%2Flogs%2Fa%2Bb.log');
    expect(file.request.headers.get('Accept')).toBe('text/plain');
    api.directory('/logs', '*.log').subscribe();
    const directory = http.expectOne((request) => request.url.endsWith('logging'));
    expect(directory.request.params.get('wildcard')).toBe('*.log');
    api.setLoggerLevel('org.x', 'DEBUG').subscribe();
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toEqual({
      logger: 'org.x',
      level: 'DEBUG',
    });
    api.addLogger('org.y', 'WARN').subscribe();
    const post = http.expectOne((r) => r.method === 'POST').request.body as FormData;
    expect([post.get('logger'), post.get('level')]).toEqual(['org.y', 'WARN']);
    api.reconfigure().subscribe();
    expect(http.expectOne((r) => r.method === 'PUT').request.body).toEqual({ reconfigure: true });
  });
});
