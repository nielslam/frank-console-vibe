import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { destinationFor, schedulingRoute } from './app';
import { FrankApi } from './frank-api';
import { SchedulingApi } from './scheduling-api';
import {
  EMPTY_JOB,
  JobRow,
  MonitorEvents,
  adaptersFor,
  filterJobs,
  filterSummary,
  focusFieldById,
  formatInZone,
  formatInterval,
  jobFormData,
  jobRows,
  jobToForm,
  scheduleOf,
  sourceKey,
  sourcesFor,
  toOptions,
  triggerPayload,
  triggerToForm,
  validateJob,
  validateTrigger,
  zoneLabel,
  zoneOffset,
} from './scheduling';
import { buildIndex, search } from './search-index';

// Vaste momenten: winter- en zomertijd in Amsterdam, zodat tijdzonetests niet van de klok afhangen.
const WINTER = Date.UTC(2026, 11, 10, 2, 0, 0); // 10 dec 2026 02:00 UTC
const SUMMER = Date.UTC(2026, 6, 1, 2, 0, 0); // 1 jul 2026 02:00 UTC

const job = (name: string, group: string, extra: Partial<JobRow> = {}): JobRow => ({
  name,
  group,
  description: '-',
  state: 'NORMAL',
  type: 'CONFIGURATION',
  triggers: [],
  messages: [],
  ...extra,
});

const EVENTS: MonitorEvents = {
  'Pipe Exception': { sources: { ScheduledPing: ['Echo'], OrderProcessor: ['Validate', 'Echo'] } },
  'Receiver Shutdown': { sources: { ScheduledPing: ['ScheduledPingReceiver'] } },
};

describe('scheduler time zones', () => {
  it('renders an instant in the server zone, independent of the browser', () => {
    expect(formatInZone(WINTER, 'Etc/UTC')).toContain('02:00:00');
    expect(formatInZone(WINTER, 'Europe/Amsterdam')).toContain('03:00:00');
    expect(formatInZone(SUMMER, 'Europe/Amsterdam')).toContain('04:00:00');
    expect(formatInZone(WINTER, 'America/New_York')).toContain('9 Dec');
  });

  it('labels zones with their offset at that moment, including daylight saving', () => {
    expect(zoneOffset('Etc/UTC', WINTER)).toBe('UTC+00:00');
    expect(zoneOffset('Europe/Amsterdam', WINTER)).toBe('UTC+01:00');
    expect(zoneOffset('Europe/Amsterdam', SUMMER)).toBe('UTC+02:00');
    expect(zoneLabel('Asia/Kolkata', WINTER)).toBe('Asia/Kolkata (UTC+05:30)');
  });

  it('leaves missing times empty and falls back on unknown zones', () => {
    expect(formatInZone(undefined, 'Etc/UTC')).toBe('');
    expect(formatInZone(0, 'Etc/UTC')).toBe('');
    expect(formatInZone(WINTER, 'Not/AZone')).not.toBe('');
  });
});

describe('scheduler jobs', () => {
  it('describes cron and interval schedules', () => {
    expect(formatInterval(3_600_000)).toBe('every 1 hour');
    expect(formatInterval(90_000)).toBe('every 90 seconds');
    expect(formatInterval(60_000)).toBe('every 1 minute');
    expect(formatInterval(1_500)).toBe('every 1500 ms');
    expect(scheduleOf({ triggers: [{ name: 'a', cronExpression: '0 0 3 * * ?' }] })).toBe(
      'cron 0 0 3 * * ?',
    );
    expect(scheduleOf({ triggers: [{ name: 'a', repeatInterval: 300000 }] })).toBe(
      'every 5 minutes',
    );
  });

  it('flattens groups, keeps duplicate names apart and filters by URL state', () => {
    const rows = jobRows({
      SchedulerDemo: [job('Ping', 'SchedulerDemo')],
      Other: [job('Ping', 'Other', { state: 'PAUSED' }), job('Cleanup', 'Other')],
    });
    expect(rows.map((row) => `${row.group}/${row.name}`)).toEqual([
      'Other/Cleanup',
      'Other/Ping',
      'SchedulerDemo/Ping',
    ]);
    expect(filterJobs(rows, { q: 'ping', group: '', state: '' })).toHaveLength(2);
    expect(filterJobs(rows, { q: 'ping', group: 'Other', state: '' })[0].state).toBe('PAUSED');
    expect(filterJobs(rows, { q: '', group: '', state: 'PAUSED' })).toHaveLength(1);
  });

  it('never searches job messages', () => {
    const rows = [
      job('Ping', 'G', { messages: [{ date: 1, level: 'INFO', text: 'secret-payload' }] }),
    ];
    expect(filterJobs(rows, { q: 'secret', group: '', state: '' })).toHaveLength(0);
  });

  it('validates required fields, cron shape and interval like CreateScheduledJob', () => {
    expect(Object.keys(validateJob(EMPTY_JOB)).sort()).toEqual(
      ['adapter', 'configuration', 'cron', 'group', 'listener', 'name'].sort(),
    );
    const valid = {
      ...EMPTY_JOB,
      name: 'Nightly',
      group: 'ParityDb',
      configuration: 'SchedulerDemo',
      adapter: 'ScheduledPing',
      listener: 'SchedulerDemoPing',
      cron: '0 0 3 * * ?',
    };
    expect(validateJob(valid)).toEqual({});
    expect(validateJob({ ...valid, cron: '0 3 * *' }).cron).toMatch(/six or seven/);
    expect(validateJob({ ...valid, cron: '', interval: '10s' }).interval).toBeTruthy();
    expect(validateJob({ ...valid, cron: '', interval: '0' }).interval).toBeTruthy();
    expect(validateJob({ ...valid, description: 'x'.repeat(256) }).description).toBeTruthy();
  });

  it('builds the multipart body; editing omits empty cron, interval and lockkey', () => {
    const form = {
      ...EMPTY_JOB,
      name: ' Nightly ',
      group: 'ParityDb',
      configuration: 'SchedulerDemo',
      adapter: 'ScheduledPing',
      listener: 'SchedulerDemoPing',
      cron: '0 0 3 * * ?',
    };
    const created = jobFormData(form, false);
    expect(created.get('name')).toBe('Nightly');
    expect(created.get('interval')).toBe('');
    expect(created.get('message')).toBe('');
    expect(created.get('description')).toBe('');
    expect(created.get('locker')).toBe('false');
    const edited = jobFormData(form, true);
    expect(edited.has('interval')).toBe(false);
    expect(edited.has('lockkey')).toBe(false);
    expect(edited.get('cron')).toBe('0 0 3 * * ?');
  });

  it('fills the edit form from a database job', () => {
    const form = jobToForm({
      ...job('Probe', 'ParityDb', { type: 'DATABASE' }),
      adapter: 'ScheduledPing',
      configuration: 'SchedulerDemo',
      listener: 'SchedulerDemoPing',
      message: 'probe',
      locker: true,
      lockkey: 'lock4[Probe]',
      triggers: [{ name: 'Probe', repeatInterval: 60000 }],
    });
    expect(form).toEqual(
      expect.objectContaining({ interval: '60000', cron: '', description: '', locker: true }),
    );
  });
});

describe('monitor triggers', () => {
  it('offers only adapters and sources that report the chosen events', () => {
    expect(adaptersFor(EVENTS, ['Receiver Shutdown'])).toEqual(['ScheduledPing']);
    expect(adaptersFor(EVENTS, ['Pipe Exception'])).toEqual(['OrderProcessor', 'ScheduledPing']);
    expect(sourcesFor(EVENTS, ['Pipe Exception']).map((s) => `${s.adapter}/${s.source}`)).toEqual([
      'OrderProcessor/Echo',
      'OrderProcessor/Validate',
      'ScheduledPing/Echo',
    ]);
  });

  it('validates like the existing console and Trigger.configure()', () => {
    const base = { ...triggerToForm(undefined), events: ['Pipe Exception'] };
    expect(validateTrigger(base)).toEqual({});
    expect(validateTrigger({ ...base, events: [] }).events).toBeTruthy();
    expect(validateTrigger({ ...base, threshold: 3 }).period).toMatch(/both/);
    expect(validateTrigger({ ...base, period: -1 }).period).toBeTruthy();
    expect(validateTrigger({ ...base, threshold: 1.5, period: 10 }).threshold).toBeTruthy();
    expect(validateTrigger({ ...base, filter: 'ADAPTER' }).adapters).toBeTruthy();
    expect(validateTrigger({ ...base, filter: 'SOURCE' }).sources).toBeTruthy();
  });

  it('keys SOURCE filters by adapter name, as Monitoring.updateTrigger reads them', () => {
    const payload = triggerPayload({
      ...triggerToForm(undefined),
      events: ['Pipe Exception'],
      filter: 'SOURCE',
      sources: [
        sourceKey('OrderProcessor', 'Echo'),
        sourceKey('OrderProcessor', 'Validate'),
        sourceKey('ScheduledPing', 'Echo'),
      ],
    });
    expect(payload['sources']).toEqual({
      OrderProcessor: ['Echo', 'Validate'],
      ScheduledPing: ['Echo'],
    });
    expect(payload['adapters']).toBeUndefined();
  });

  it('round-trips a served trigger into the form and back', () => {
    const served = {
      type: 'ALARM',
      events: ['Pipe Exception'],
      severity: 'CRITICAL',
      threshold: 3,
      period: 600,
      filter: 'ADAPTER',
      sources: { ScheduledPing: [] },
    };
    const form = triggerToForm(served);
    expect(form.adapters).toEqual(['ScheduledPing']);
    expect(triggerPayload(form)).toEqual({
      type: 'ALARM',
      events: ['Pipe Exception'],
      severity: 'CRITICAL',
      threshold: 3,
      period: 600,
      filter: 'ADAPTER',
      adapters: ['ScheduledPing'],
    });
    expect(filterSummary(served)).toBe('Adapters: ScheduledPing');
  });
});

describe('scheduler and monitor navigation', () => {
  it('maps context routes to their own permissions', () => {
    expect(schedulingRoute('/scheduler/edit/ParityDb/Nightly%20ping')).toEqual({
      title: 'Edit Job',
      permission: 'updateSchedule',
    });
    expect(schedulingRoute('/monitors/Sender%20timeout/triggers/new')?.permission).toBe(
      'addTrigger',
    );
    expect(schedulingRoute('/monitors/Sender%20timeout/triggers/2')?.permission).toBe(
      'updateTrigger',
    );
    expect(schedulingRoute('/monitors/new')).toBeNull();
    expect(destinationFor('/monitors/new')?.permission).toBe('addMonitor');
    expect(destinationFor('/scheduler/new')?.permission).toBe('createSchedule');
  });

  it('finds Scheduler and Monitors as menu pages by their old names', () => {
    const index = buildIndex({ permissions: new Set(['getSchedules', 'getMonitors']) });
    expect(search(index, 'Schedules')[0]).toEqual(
      expect.objectContaining({ title: 'Scheduler', group: 'Pages' }),
    );
    expect(search(index, 'Monitoring')[0].title).toBe('Monitors');
    expect(search(index, 'Add new schedule')).toEqual([]);
  });

  it('indexes job names per group only with getSchedules, never messages', () => {
    const jobs = [
      { group: 'SchedulerDemo', name: 'Parity ping' },
      { group: 'Other', name: 'Parity ping' },
    ];
    const index = buildIndex({ permissions: new Set(['getSchedules']), jobs });
    const found = search(index, 'Parity ping');
    expect(found.map((entry) => entry.url).sort()).toEqual([
      '/scheduler?group=Other&q=Parity+ping',
      '/scheduler?group=SchedulerDemo&q=Parity+ping',
    ]);
    expect(
      buildIndex({ permissions: new Set(['getAdapters']), jobs }).some((e) =>
        e.id.startsWith('job:'),
      ),
    ).toBe(false);
  });
});

describe('SchedulingApi', () => {
  let http: HttpTestingController;
  let api: SchedulingApi;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(SchedulingApi);
  });

  afterEach(() => http.verify());

  it('sends job actions to the encoded group and job, with JSON action', () => {
    api.jobAction('Parity Db', 'Nightly/ping', 'pause').subscribe();
    const request = http.expectOne((r) =>
      r.url.endsWith('/iaf/api/schedules/Parity%20Db/jobs/Nightly%2Fping'),
    );
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ action: 'pause' });
    request.flush(null, { status: 202, statusText: 'Accepted' });
  });

  it('updates a job under its original key and deletes it there', () => {
    api
      .updateJob('ParityDb', 'Probe', jobFormData({ ...EMPTY_JOB, name: 'Renamed' }, true))
      .subscribe();
    const put = http.expectOne((r) => r.url.endsWith('/schedules/ParityDb/jobs/Probe'));
    expect(put.request.method).toBe('PUT');
    expect(put.request.body instanceof FormData).toBe(true);
    put.flush(null);
    api.deleteJob('ParityDb', 'Probe').subscribe();
    expect(
      http.expectOne((r) => r.url.endsWith('/schedules/ParityDb/jobs/Probe')).request.method,
    ).toBe('DELETE');
  });

  it('targets monitor and trigger in the selected configuration', () => {
    api
      .updateMonitor('Scheduler Demo', 'Parity receiver shutdown', { action: 'raise' })
      .subscribe();
    const raise = http.expectOne((r) =>
      r.url.endsWith('/configurations/Scheduler%20Demo/monitors/Parity%20receiver%20shutdown'),
    );
    expect(raise.request.body).toEqual({ action: 'raise' });
    raise.flush(null);
    api.deleteTrigger('SchedulerDemo', 'Parity pipe exception', { id: 0 } as never).subscribe();
    expect(
      http.expectOne((r) =>
        r.url.endsWith(
          '/configurations/SchedulerDemo/monitors/Parity%20pipe%20exception/triggers/0',
        ),
      ).request.method,
    ).toBe('DELETE');
    expect(api.monitorXmlUrl('SchedulerDemo')).toMatch(
      /configurations\/SchedulerDemo\/monitors\?xml=true$/,
    );
  });

  it('reads the server zone and only the database flag from environment variables', () => {
    TestBed.inject(FrankApi).permissions.set(new Set(['getEnvironmentVariables']));
    let result: unknown;
    api.context().subscribe((context) => (result = context));
    http
      .expectOne((r) => r.url.endsWith('server/info'))
      .flush({ serverTimezone: 'Europe/Amsterdam' });
    http
      .expectOne((r) => r.url.endsWith('environmentvariables'))
      .flush({
        'Application Constants': {
          Global: { 'loadDatabaseSchedules.active': 'true', secret: 'x' },
        },
      });
    expect(result).toEqual({ timezone: 'Europe/Amsterdam', databaseSchedules: true });
  });

  it('keeps only adapters with a JavaListener as job targets', () => {
    let result: unknown;
    api.adapterOptions().subscribe((list) => (result = list));
    http
      .expectOne((r) => r.url.endsWith('adapters'))
      .flush({
        'SchedulerDemo/ScheduledPing': {
          configuration: 'SchedulerDemo',
          name: 'ScheduledPing',
          receivers: [
            { listener: { name: 'SchedulerDemoPing', class: 'JavaListener [SchedulerDemoPing]' } },
          ],
        },
        'X/Api': {
          configuration: 'X',
          name: 'Api',
          receivers: [{ listener: { name: 'l', class: 'ApiListener' } }],
        },
      });
    expect(result).toEqual([
      { configuration: 'SchedulerDemo', name: 'ScheduledPing', listeners: ['SchedulerDemoPing'] },
    ]);
  });
});

describe('form helpers', () => {
  it('turns names into ff-select options with equal value and label', () => {
    expect(toOptions(['A', 'B'])).toEqual([
      { value: 'A', label: 'A' },
      { value: 'B', label: 'B' },
    ]);
  });

  it('focuses the control inside a form field by the field id', () => {
    const field = document.createElement('div');
    field.id = 'probe-field';
    field.innerHTML = '<label>Name</label><input />';
    document.body.append(field);
    focusFieldById('probe-field');
    expect(document.activeElement).toBe(field.querySelector('input'));
    field.remove();
  });
});
