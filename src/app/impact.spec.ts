import {
  adapterImpact,
  isStale,
  jobImpact,
  loadingImpact,
  messageImpact,
  monitorImpact,
  nameList,
  reloadImpact,
  schedulerImpact,
  unknownImpact,
  versionImpact,
  withInstances,
  withStage,
} from './impact';

const texts = (impact: { lines: Array<{ text: string }> }) => impact.lines.map((l) => l.text);

const adapter = {
  name: 'InvoiceAdapter',
  configuration: 'Billing',
  state: 'started',
  errorStoreMessageCount: 4,
  receivers: [
    { name: 'InvoiceQueue', state: 'started', threadCount: 2, maxThreadCount: 5 },
    { name: 'InvoiceHttp', state: 'started', threadCount: 1 },
    { name: 'Old', state: 'stopped' },
  ],
};

describe('impact', () => {
  it('lists names, the first ten and how many more', () => {
    const names = Array.from({ length: 13 }, (_, i) => `A${i + 1}`);
    expect(nameList(names)).toBe('A1, A2, A3, A4, A5, A6, A7, A8, A9, A10 and 3 more');
    expect(nameList(['A', 'B'])).toBe('A, B');
  });

  it('stop adapter: receivers, in-process messages and error store; warning tone', () => {
    const impact = adapterImpact({ adapter, action: 'stop', inProcess: 12 });
    expect(texts(impact)).toEqual([
      'Adapter InvoiceAdapter: started → stopped.',
      'Stops 2 receivers (InvoiceQueue, InvoiceHttp).',
      '12 messages currently in process will finish or be rolled back.',
      'Error store keeps 4 messages.',
    ]);
    expect(impact.risky).toBe(true);
  });

  it('start adapter with nothing in process is calm', () => {
    const impact = adapterImpact({
      adapter: { ...adapter, state: 'stopped', errorStoreMessageCount: 0 },
      action: 'start',
      inProcess: 0,
    });
    expect(texts(impact)).toContain('Starts 1 receiver (Old).');
    expect(impact.risky).toBe(false);
  });

  it('stop adapter with unknown in-process count says so honestly', () => {
    const impact = adapterImpact({ adapter, action: 'stop', inProcess: null });
    expect(texts(impact)).toContain('Messages in process: unknown (statistics not available).');
  });

  it('stop receiver: current vs new state and remaining receivers', () => {
    const impact = adapterImpact({
      adapter,
      action: 'stop',
      receiver: adapter.receivers[0],
      inProcess: 0,
    });
    expect(texts(impact)).toEqual([
      'Receiver InvoiceQueue: started → stopped.',
      'Adapter InvoiceAdapter keeps receiving through 1 other receiver: InvoiceHttp.',
      'No messages are in process right now.',
    ]);
  });

  it('threads: current and new thread count', () => {
    expect(
      texts(adapterImpact({ adapter, action: 'incthread', receiver: adapter.receivers[0] }))[0],
    ).toBe('Threads of receiver InvoiceQueue: 2 → 3 (max 5).');
    const dec = adapterImpact({
      adapter,
      action: 'decthread',
      receiver: adapter.receivers[1],
      inProcess: 0,
    });
    expect(texts(dec)[0]).toBe('Threads of receiver InvoiceHttp: 1 → 0.');
    expect(dec.risky).toBe(true);
  });

  it('reload configuration: restarted adapters and which ones are processing', () => {
    const adapters = Array.from({ length: 12 }, (_, i) => ({
      name: `Adapter${String(i + 1).padStart(2, '0')}`,
      configuration: 'Billing',
      state: 'started',
    }));
    const inProcess = Object.fromEntries(adapters.map((a) => [a.name, 0]));
    inProcess['Adapter03'] = 2;
    const impact = reloadImpact({
      configuration: 'Billing',
      adapters: [...adapters, { name: 'Other', configuration: 'X', state: 'started' }],
      inProcess,
    });
    expect(texts(impact)[0]).toBe(
      'Restarts 12 adapters: Adapter01, Adapter02, Adapter03, Adapter04, Adapter05, Adapter06, Adapter07, Adapter08, Adapter09, Adapter10 and 2 more.',
    );
    expect(texts(impact)[1]).toContain('1 of them is currently processing messages (Adapter03)');
    expect(impact.risky).toBe(true);
  });

  it('reload all configurations without statistics: processing state unknown', () => {
    const impact = reloadImpact({
      configuration: null,
      adapters: [
        { name: 'A', configuration: 'X', state: 'started' },
        { name: 'B', configuration: 'Y', state: 'started' },
      ],
      inProcess: null,
    });
    expect(texts(impact)).toEqual([
      'Restarts 2 adapters in 2 configurations.',
      'Whether they are processing messages right now is unknown.',
    ]);
    expect(impact.lines[0].detail).toBe('A, B');
  });

  it('versions: activate names the current and the new active version', () => {
    const versions = [{ version: '3', active: true, loaded: true }, { version: '4' }];
    expect(texts(versionImpact({ kind: 'activate', version: versions[1], versions }))).toEqual([
      'Active version now: 3.',
      'Becomes active: 4. It runs after the next reload.',
      'Running now: 3.',
    ]);
    const remove = versionImpact({ kind: 'delete', version: versions[0], versions });
    expect(remove.risky).toBe(true);
    expect(texts(remove)[0]).toBe('Deletes version 3; 1 version remain.');
    expect(texts(versionImpact({ kind: 'reload', versions }))).toEqual([
      'Running now: 3.',
      'After the reload version 3 runs.',
    ]);
  });

  it('scheduler and jobs: next fire time affected', () => {
    const format = (t: number) => `T${t}`;
    expect(
      texts(
        jobImpact({
          action: 'pause',
          job: { name: 'J', state: 'NORMAL' },
          nextFireTime: 5,
          schedulerStarted: true,
          format,
        }),
      ),
    ).toEqual(['Next run T5 is skipped.', 'State: NORMAL → paused.']);
    expect(
      jobImpact({
        action: 'delete',
        job: { name: 'J' },
        nextFireTime: 5,
        schedulerStarted: true,
        format,
      }).risky,
    ).toBe(true);
    const pause = schedulerImpact({
      action: 'pause',
      jobs: [
        { name: 'Late', nextFireTime: 20 },
        { name: 'Early', nextFireTime: 15 },
      ],
      now: 10,
      format,
    });
    expect(texts(pause)).toEqual([
      '2 jobs stop firing while paused.',
      'First affected run: Early at T15.',
    ]);
  });

  it('monitors: alarm state and destinations', () => {
    const monitor = { name: 'M', raised: false, triggers: [{}, {}] };
    expect(texts(monitorImpact({ kind: 'raise', monitor, destinations: ['mail'] }))).toEqual([
      'Alarm: clear → raised (WARNING).',
      'Notifies 1 destination (mail).',
    ]);
    expect(texts(monitorImpact({ kind: 'delete-trigger', monitor, destinations: [] }))).toEqual([
      '1 trigger remain on M.',
    ]);
  });

  it('messages: count, store and target state', () => {
    expect(
      texts(messageImpact({ action: 'move', count: 3, store: 'Error store', target: 'Available' })),
    ).toEqual(['Moves 3 messages from Error store to Available.']);
    expect(messageImpact({ action: 'delete', count: 1, store: 'Error store' }).risky).toBe(true);
    expect(messageImpact({ action: 'resend', count: 1, store: 'S' }).risky).toBe(false);
  });

  it('PRD: banner and typing the name for destructive actions only', () => {
    const base = adapterImpact({ adapter, action: 'stop', inProcess: 0 });
    const prd = withStage(base, { stage: 'prd', destructive: true, name: 'InvoiceAdapter' });
    expect(prd.stage).toBe('PRD');
    expect(prd.typeToConfirm).toBe('InvoiceAdapter');
    expect(
      withStage(base, { stage: 'PRD', destructive: false, name: 'X' }).typeToConfirm,
    ).toBeUndefined();
    const acc = withStage(base, { stage: 'ACC', destructive: true, name: 'X' });
    expect(acc.stage).toBe('ACC');
    expect(acc.risky).toBe(true);
    expect(acc.typeToConfirm).toBeUndefined();
    expect(withStage(base, { stage: 'TST', destructive: true, name: 'X' })).toBe(base);
  });

  it('unknown impact is honest and still gets the PRD rule', () => {
    const unknown = withStage(unknownImpact('the adapter list could not be fetched.'), {
      stage: 'PRD',
      destructive: true,
      name: 'Billing',
    });
    expect(unknown.state).toBe('unknown');
    expect(texts(unknown)).toEqual(['Impact unknown: the adapter list could not be fetched.']);
    expect(unknown.typeToConfirm).toBe('Billing');
    expect(loadingImpact().state).toBe('loading');
  });

  it('staleness: older than the refresh interval or never loaded', () => {
    expect(isStale(null, 100, 30)).toBe(true);
    expect(isStale(80, 100, 30)).toBe(false);
    expect(isStale(60, 100, 30)).toBe(true);
  });

  it('cluster: names each instance', () => {
    const impact = withInstances(loadingImpact(), ['node-1', 'node-2']);
    expect(texts(impact)[0]).toBe('Runs on 2 instances: node-1, node-2.');
    expect(texts(withInstances(loadingImpact(), ['node-1']))[0]).toBe(
      'Runs on instance node-1 only.',
    );
  });
});
