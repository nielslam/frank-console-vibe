import {
  investigateLinks,
  ladybugId,
  pickLogFile,
  timeOf,
  timeWindow,
  widerWindow,
  windowFromParams,
  windowLabel,
  windowParams,
} from './investigate';
import { LogEntry, viewLines } from './logging';

const at = new Date(2026, 11, 14, 10, 15, 30).getTime();

describe('time window', () => {
  it('spans ±30 s around the moment by default', () => {
    const window = timeWindow(at);
    expect(window.to - window.from).toBe(60_000);
    expect(window.from).toBe(at - 30_000);
  });

  it('round-trips through query parameters and rejects nonsense', () => {
    const window = timeWindow(at, 120);
    const params = windowParams(window);
    expect(params).toEqual({ around: String(at), window: '120' });
    expect(windowFromParams(params.around, params.window)).toEqual(window);
    expect(windowFromParams(String(at), 'x')?.seconds).toBe(30);
    expect(windowFromParams('2026-12-14T09:15:30Z', null)?.around).toBe(
      Date.parse('2026-12-14T09:15:30Z'),
    );
    expect(windowFromParams('soon', '30')).toBeNull();
    expect(windowFromParams(null, '30')).toBeNull();
    expect(windowParams(null)).toEqual({ around: null, window: null });
  });

  it('widens in steps up to an hour', () => {
    expect(widerWindow(timeWindow(at))?.seconds).toBe(120);
    expect(widerWindow(timeWindow(at, 600))?.seconds).toBe(3600);
    expect(widerWindow(timeWindow(at, 3600))).toBeNull();
    expect([30, 120, 3600].map(windowLabel)).toEqual(['±30 s', '±2 min', '±1 h']);
  });

  it('parses Frank log timestamps in local time', () => {
    expect(timeOf('2026-12-14 10:15:30,250 INFO  [main] x')).toBe(at + 250);
    expect(timeOf('2026-12-14T10:15:30.5 x')).toBe(at + 500);
    expect(timeOf('\tat nl.nn.Pipe.run(Pipe.java:12)')).toBeNull();
  });

  it('keeps only lines inside the window; stack traces follow their line', () => {
    const text = [
      '2026-12-14 10:14:00,000 INFO  early',
      '2026-12-14 10:15:10,000 ERROR failed',
      '\tat nl.Pipe.run(Pipe.java:1)',
      '2026-12-14 10:16:30,000 INFO  late',
    ].join('\n');
    const view = viewLines(text, '', '', 1000, 0, timeWindow(at));
    expect(view.lines.map((line) => line.number)).toEqual([2, 3]);
    expect(viewLines(text, '', '', 1000, 0, timeWindow(at, 120)).lines.length).toBe(4);
  });
});

describe('log file choice', () => {
  const file = (name: string, lastModified: number): LogEntry => ({
    name,
    path: '/logs/' + name,
    type: 'file',
    lastModified,
  });

  it('prefers the application log still written after the moment', () => {
    const list = [
      file('frank-stats.log', at + 1000),
      file('frank.log', at + 5000),
      file('frank.log.1', at - 60_000),
      { ...file('old', 0), type: 'directory' as const },
    ];
    expect(pickLogFile(list, at)?.name).toBe('frank.log');
  });

  it('picks the rotated file that covers an older moment', () => {
    const list = [file('frank.log', at + 90_000_000), file('frank.log.1', at + 3_600_000)];
    expect(pickLogFile(list, at)?.name).toBe('frank.log.1');
    expect(pickLogFile([file('frank.log.1', at), file('frank.log', at)], at)?.name).toBe(
      'frank.log',
    );
    expect(
      pickLogFile([file('frank.log.1', at + 10), file('frank.log.2', at - 10)], at)?.name,
    ).toBe('frank.log.1');
    expect(pickLogFile([file('notes.txt', at)], at)).toBeNull();
  });
});

describe('investigate links', () => {
  const all = () => true;
  const context = {
    configuration: 'Demo',
    adapter: 'InvoiceProcessor',
    at,
    correlationId: 'corr-a',
    message: '<invoice/>',
    logFile: { directory: '/logs', name: 'frank.log' },
  };

  it('builds logs, Ladybug, test, statistics and status links without payload in URLs', () => {
    const links = investigateLinks(context, all);
    expect(links.map((link) => link.kind)).toEqual([
      'logs',
      'ladybug',
      'test',
      'statistics',
      'status',
    ]);
    expect(links[0].path).toEqual(['/logging', '/logs', 'frank.log']);
    expect(links[0].query).toEqual({ around: String(at), window: '30' });
    expect(links[1].copy).toEqual({ label: 'Correlation ID', value: 'corr-a' });
    expect(links[2].message).toBe('<invoice/>');
    for (const link of links) expect(JSON.stringify(link.query)).not.toContain('invoice/');
  });

  it('hides links without permission and carries an explicit member', () => {
    const links = investigateLinks(
      { ...context, member: 'worker-2', logFile: null, omitStatus: true },
      (name) => name === 'getLogDirectory' || name === 'getAdapterStatistics',
    );
    expect(links.map((link) => link.kind)).toEqual(['logs', 'statistics']);
    expect(links[0].path).toBe('/logging');
    expect(links[0].query['member']).toBe('worker-2');
    const withoutViewer = investigateLinks(
      { ...context, omitStatus: true },
      (name) => name === 'getLogDirectory',
    );
    expect(withoutViewer[0].path).toBe('/logging');
    expect(withoutViewer[0].query).toEqual({ around: String(at), window: '30' });
  });

  it('falls back to the original id and to a plain test link', () => {
    expect(ladybugId({ originalId: 'm-1' })).toEqual({ label: 'Message ID', value: 'm-1' });
    expect(ladybugId({})).toBeNull();
    const test = investigateLinks({ configuration: 'D', adapter: 'A' }, all).find(
      (link) => link.kind === 'test',
    );
    expect(test?.label).toBe('Test a PipeLine');
    expect(test?.message).toBeUndefined();
  });
});
