import { expect, Page, Request, test } from '@playwright/test';

const path = '/iaf/gui/';
const READ = [
  'getAdapters',
  'getSchedules',
  'getMonitors',
  'getEnvironmentVariables',
  'getTrigger',
];
const MUTATE = [
  'updateScheduler',
  'trigger',
  'createSchedule',
  'updateSchedule',
  'deleteSchedules',
  'addMonitor',
  'updateMonitor',
  'deleteMonitor',
  'getTriggers',
  'addTrigger',
  'updateTrigger',
  'deleteTrigger',
];

// Gecontroleerde tijdzones: server Amsterdam, browser New York (zie test.use hieronder).
const NIGHTLY = Date.UTC(2026, 11, 11, 2, 0, 0); // 03:00 in Amsterdam, 21:00 (10 dec) in New York
const PREVIOUS = Date.UTC(2026, 11, 10, 7, 30, 0); // 08:30 Amsterdam
const STARTED = Date.UTC(2026, 11, 10, 6, 0, 0);

function schedules(state = 'started') {
  return {
    scheduler: {
      name: 'FF-Scheduler',
      state,
      version: '2.5.2',
      threadPoolSize: 5,
      runningSince: STARTED,
      jobsExecuted: 42,
    },
    jobs: {
      SchedulerDemo: [
        {
          name: 'Parity nightly ping',
          group: 'SchedulerDemo',
          description: 'Nachtjob',
          state: 'NORMAL',
          type: 'CONFIGURATION',
          triggers: [
            {
              name: 'n',
              triggerType: 'cron',
              cronExpression: '0 0 3 * * ?',
              nextFireTime: NIGHTLY,
            },
          ],
          messages: [{ date: PREVIOUS, level: 'INFO', text: 'job successfully configured' }],
        },
      ],
      ParityDb: [
        {
          name: 'Database probe',
          group: 'ParityDb',
          description: '-',
          state: 'PAUSED',
          type: 'DATABASE',
          triggers: [
            {
              name: 'p',
              triggerType: 'simple',
              repeatInterval: 3_600_000,
              nextFireTime: NIGHTLY,
              previousFireTime: PREVIOUS,
            },
          ],
          messages: [],
        },
        {
          name: 'Parity nightly ping',
          group: 'ParityDb',
          description: 'Same name, other group',
          state: 'NORMAL',
          type: 'DATABASE',
          triggers: [{ name: 'q', triggerType: 'cron', cronExpression: '0 15 4 * * ?' }],
          messages: [],
        },
      ],
    },
  };
}

function monitors(configuration: string) {
  if (configuration !== 'SchedulerDemo')
    return { monitors: [], eventTypes: ['TECHNICAL'], destinations: [] };
  return {
    eventTypes: ['TECHNICAL', 'FUNCTIONAL', 'HEARTBEAT', 'CLEARING'],
    destinations: ['PARITY_LOG', 'MAIL'],
    monitors: [
      {
        name: 'Parity receiver shutdown',
        type: 'TECHNICAL',
        destinations: ['PARITY_LOG'],
        raised: true,
        hits: 2,
        lastHit: PREVIOUS,
        changed: PREVIOUS,
        alarm: { severity: 'WARNING', source: 'ScheduledPing / ScheduledPingReceiver' },
        triggers: [
          {
            id: 0,
            type: 'ALARM',
            events: ['Receiver Shutdown'],
            severity: 'WARNING',
            threshold: 0,
            period: 0,
            filter: 'NONE',
            sources: {},
          },
        ],
      },
      {
        name: 'Parity pipe exception',
        type: 'FUNCTIONAL',
        destinations: [],
        raised: false,
        hits: 0,
        lastHit: null,
        triggers: [
          {
            id: 0,
            type: 'ALARM',
            events: ['Pipe Exception'],
            severity: 'CRITICAL',
            threshold: 3,
            period: 600,
            filter: 'ADAPTER',
            sources: { ScheduledPing: [] },
          },
        ],
      },
    ],
  };
}

const EVENTS = {
  'Pipe Exception': { sources: { ScheduledPing: ['Echo'], OrderProcessor: ['Validate'] } },
  'Receiver Shutdown': { sources: { ScheduledPing: ['ScheduledPingReceiver'] } },
};

async function mockApi(
  page: Page,
  options: { links?: string[]; fail?: (request: Request) => boolean; schedulerState?: string } = {},
) {
  const sent: Request[] = [];
  const links = options.links ?? [...READ, ...MUTATE];
  await page.route('**/iaf/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = decodeURIComponent(url.pathname).replace(/^.*\/iaf\/api\//, '');
    if (p === 'server/info')
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'admin',
          serverTimezone: 'Europe/Amsterdam',
        },
      });
    if (p === 'securityitems')
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisAdmin', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: links.map((name) => ({ name, roles: ['IbisAdmin'] })) },
      });
    if (request.method() !== 'GET') {
      sent.push(request);
      if (options.fail?.(request))
        return route.fulfill({
          status: 500,
          json: { error: 'CronExpression is invalid', status: 'Internal Server Error' },
        });
      return route.fulfill({ status: request.method() === 'POST' ? 201 : 202, json: {} });
    }
    if (p === 'environmentvariables')
      return route.fulfill({
        json: { 'Application Constants': { Global: { 'loadDatabaseSchedules.active': 'true' } } },
      });
    if (p === 'server/configurations')
      return route.fulfill({ json: [{ name: 'MessagesDemo' }, { name: 'SchedulerDemo' }] });
    if (p === 'adapters')
      return route.fulfill({
        json: {
          'SchedulerDemo/ScheduledPing': {
            configuration: 'SchedulerDemo',
            name: 'ScheduledPing',
            receivers: [
              { name: 'r', listener: { name: 'SchedulerDemoPing', class: 'JavaListener [x]' } },
            ],
          },
        },
      });
    if (p === 'schedules') return route.fulfill({ json: schedules(options.schedulerState) });
    if (p === 'schedules/ParityDb/jobs/Database probe')
      return route.fulfill({
        json: {
          ...schedules().jobs.ParityDb[0],
          adapter: 'ScheduledPing',
          configuration: 'SchedulerDemo',
          listener: 'SchedulerDemoPing',
          message: 'probe',
          locker: false,
        },
      });
    const monitor =
      /^configurations\/([^/]+)\/monitors(?:\/([^/]+))?(?:\/triggers(?:\/(\d+))?)?$/.exec(p);
    if (monitor) {
      const [, configuration, name, trigger] = monitor;
      if (!name) return route.fulfill({ json: monitors(configuration) });
      if (trigger)
        return route.fulfill({
          json: {
            trigger: monitors(configuration).monitors.find((m) => m.name === name)!.triggers[
              Number(trigger)
            ],
            events: EVENTS,
            severities: ['HARMLESS', 'WARNING', 'CRITICAL', 'FATAL'],
          },
        });
      return route.fulfill({
        json: { events: EVENTS, severities: ['HARMLESS', 'WARNING', 'CRITICAL', 'FATAL'] },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return sent;
}

test.use({ timezoneId: 'America/New_York' });

test.describe('scheduler', () => {
  test('shows times in the server zone, keeps filters in the URL and pauses the chosen job', async ({
    page,
  }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/scheduler');
    await expect(page.getByRole('heading', { name: 'Scheduler', level: 1 })).toBeVisible();
    await expect(page.getByTestId('server-zone')).toHaveText('Europe/Amsterdam (UTC+01:00)');
    await expect(
      page.getByText(/Your browser is set to America\/New_York \(UTC-05:00\)/),
    ).toBeVisible();
    // 02:00 UTC is 03:00 servertijd; de browser (New York) zou 21:00 tonen.
    await expect(page.getByRole('row', { name: /SchedulerDemo/ })).toContainText(
      '11 Dec 2026, 03:00:00',
    );
    await expect(page.getByText('21:00:00')).toHaveCount(0);

    await page.getByLabel('Job group', { exact: true }).selectOption('ParityDb');
    await page.getByLabel('Search job, group or schedule', { exact: true }).fill('nightly');
    await expect(page).toHaveURL(/group=ParityDb/);
    await expect(page).toHaveURL(/q=nightly/);
    await page.reload();
    await expect(page.getByText('1 of 3 jobs')).toBeVisible();
    const row = page.getByRole('row', { name: /Parity nightly ping/ });
    await expect(row).toContainText('ParityDb');
    await row.getByRole('button', { name: 'Actions for Parity nightly ping' }).click();
    await page.getByRole('menuitem', { name: 'Pause' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pause job' });
    await expect(dialog).toContainText('Parity nightly ping');
    await expect(dialog).toContainText('ParityDb');
    await expect(dialog).toContainText('cron 0 15 4 * * ?');
    await dialog.getByRole('button', { name: 'Pause' }).click();
    await expect(
      page.getByText('Job “Parity nightly ping” (ParityDb) paused.'),
    ).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(decodeURIComponent(new URL(sent[0].url()).pathname)).toMatch(
      /\/schedules\/ParityDb\/jobs\/Parity nightly ping$/,
    );
    expect(sent[0].method()).toBe('PUT');
    expect(sent[0].postDataJSON()).toEqual({ action: 'pause' });
  });

  test('resumes a paused job, deletes only database jobs and confirms pausing the scheduler', async ({
    page,
  }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/scheduler?state=PAUSED');
    await page.getByRole('button', { name: 'Actions for Database probe' }).click();
    await page.getByRole('menuitem', { name: 'Resume' }).click();
    await page
      .getByRole('dialog', { name: 'Resume job' })
      .getByRole('button', { name: 'Resume' })
      .click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].postDataJSON()).toEqual({ action: 'resume' });

    await page.goto(path + '#/scheduler?group=SchedulerDemo');
    await page.getByRole('button', { name: 'Actions for Parity nightly ping' }).click();
    await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeDisabled();
    await expect(page.getByRole('menuitem', { name: /Edit/ })).toBeDisabled();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Pause scheduler' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pause scheduler' });
    await expect(dialog).toContainText('FF-Scheduler');
    await expect(dialog).toContainText('Europe/Amsterdam');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(sent).toHaveLength(1);
    await page.getByRole('button', { name: 'Pause scheduler' }).click();
    await page
      .getByRole('dialog', { name: 'Pause scheduler' })
      .getByRole('button', { name: 'Pause' })
      .click();
    await expect.poll(() => sent.length).toBe(2);
    expect(new URL(sent[1].url()).pathname).toMatch(/\/iaf\/api\/schedules$/);
    expect(sent[1].postDataJSON()).toEqual({ action: 'pause' });
  });

  test('read-only role sees disabled actions with a reason and no add button', async ({ page }) => {
    const sent = await mockApi(page, { links: READ });
    await page.goto(path + '#/scheduler');
    await expect(page.getByRole('button', { name: 'Pause scheduler' })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Add Job' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Actions for Database probe' }).click();
    await expect(page.getByRole('menuitem', { name: /Run now/ })).toBeDisabled();
    await expect(page.getByRole('menuitem', { name: /Run now/ })).toContainText(
      'Your role may not operate jobs.',
    );
    await page.goto(path + '#/scheduler/new');
    await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
    await page.goto(path + '#/scheduler/edit/ParityDb/Database%20probe');
    await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  test('validates a new job, confirms the concrete job and keeps values after a server error', async ({
    page,
  }) => {
    let fail = true;
    const sent = await mockApi(page, { fail: () => fail });
    await page.goto(path + '#/scheduler');
    await page.getByRole('link', { name: 'Add Job' }).click();
    await expect(page.getByRole('heading', { name: 'Add Job' })).toBeVisible();
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByText('Give the job a name.')).toBeVisible();
    await expect(page.getByText('Enter a cron expression or an interval.')).toBeVisible();
    await expect(page.getByLabel('Name', { exact: true })).toBeFocused();

    await page.getByLabel('Name', { exact: true }).fill('Morning ping');
    await page.getByLabel('Job group', { exact: true }).fill('ParityDb');
    await page.getByLabel('Configuration', { exact: true }).selectOption('SchedulerDemo');
    await page.getByLabel('Adapter', { exact: true }).selectOption('ScheduledPing');
    await expect(page.getByLabel('Listener', { exact: true })).toHaveValue('SchedulerDemoPing');
    await page.getByLabel('Cron expression', { exact: true }).fill('0 0 7 * * ?');
    await expect(page.getByText(/server time Europe\/Amsterdam/)).toBeVisible();
    await page.getByLabel('Message', { exact: true }).fill('<ping/>');
    await page.getByRole('button', { name: 'Add' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add Job' });
    await expect(dialog).toContainText('Morning ping');
    await expect(dialog).toContainText('SchedulerDemo');
    await expect(dialog).toContainText('cron 0 0 7 * * ? (Europe/Amsterdam (UTC+01:00))');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Adding the job failed (500): CronExpression is invalid',
    );
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Morning ping');
    await expect(page.getByLabel('Cron expression', { exact: true })).toHaveValue('0 0 7 * * ?');
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue('<ping/>');

    fail = false;
    await page.getByRole('button', { name: 'Add' }).click();
    await page
      .getByRole('dialog', { name: 'Add Job' })
      .getByRole('button', { name: 'Add' })
      .click();
    await expect(page).toHaveURL(/#\/scheduler\?group=ParityDb&q=Morning%20ping$/);
    const body = sent[1].postData() ?? '';
    expect(new URL(sent[1].url()).pathname).toMatch(/\/schedules$/);
    for (const [key, value] of [
      ['name', 'Morning ping'],
      ['group', 'ParityDb'],
      ['configuration', 'SchedulerDemo'],
      ['adapter', 'ScheduledPing'],
      ['listener', 'SchedulerDemoPing'],
      ['cron', '0 0 7 * * ?'],
      ['message', '<ping/>'],
    ])
      expect(body).toContain(`name="${key}"\r\n\r\n${value}\r\n`);
  });

  test('edits a database job under its original key', async ({ page }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/scheduler?group=ParityDb');
    await page.getByRole('button', { name: 'Actions for Database probe' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await expect(page).toHaveURL(/#\/scheduler\/edit\/ParityDb\/Database%20probe$/);
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Database probe');
    await expect(page.getByLabel('Name', { exact: true })).toHaveAttribute('readonly', '');
    await expect(page.getByLabel('Interval (ms)', { exact: true })).toHaveValue('3600000');
    await expect(page.getByText('every 1 hour')).toBeVisible();
    await page.getByLabel('Interval (ms)', { exact: true }).fill('1800000');
    await page.getByRole('button', { name: 'Save' }).click();
    await page
      .getByRole('dialog', { name: 'Edit Job' })
      .getByRole('button', { name: 'Save' })
      .click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].method()).toBe('PUT');
    expect(decodeURIComponent(new URL(sent[0].url()).pathname)).toMatch(
      /\/schedules\/ParityDb\/jobs\/Database probe$/,
    );
    expect(sent[0].postData()).toContain('name="interval"\r\n\r\n1800000');
    expect(sent[0].postData()).not.toContain('name="cron"');
  });
});

test.describe('monitors and triggers', () => {
  test('acts on the monitor in the configuration from the URL and switches configuration', async ({
    page,
  }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/monitors?configuration=SchedulerDemo');
    await expect(page.getByRole('heading', { name: 'Monitors', level: 1 })).toBeVisible();
    const raised = page.getByRole('listitem').filter({ hasText: 'Parity receiver shutdown' });
    await expect(raised).toContainText('Alarm · WARNING');
    await expect(page.getByRole('link', { name: /Export XML/ })).toHaveAttribute(
      'href',
      /\/iaf\/api\/configurations\/SchedulerDemo\/monitors\?xml=true$/,
    );
    await expect(raised).toContainText('ScheduledPing / ScheduledPingReceiver');
    await expect(raised).toContainText('10 Dec 2026, 08:30:00');
    await expect(raised.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
    await raised.getByRole('button', { name: 'Clear alarm' }).click();
    const dialog = page.getByRole('dialog', { name: 'Clear alarm' });
    await expect(dialog).toContainText('SchedulerDemo');
    await expect(dialog).toContainText('Parity receiver shutdown');
    await expect(dialog).toContainText('PARITY_LOG');
    await dialog.getByRole('button', { name: 'Clear alarm' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(decodeURIComponent(new URL(sent[0].url()).pathname)).toMatch(
      /\/configurations\/SchedulerDemo\/monitors\/Parity receiver shutdown$/,
    );
    expect(sent[0].postDataJSON()).toEqual({ action: 'clear' });

    await page.getByLabel('Configuration', { exact: true }).selectOption('MessagesDemo');
    await expect(page).toHaveURL(/configuration=MessagesDemo/);
    await expect(page.getByText('This configuration has no monitors.')).toBeVisible();
  });

  test('edits destinations, keeps the draft after a failure and deletes a trigger', async ({
    page,
  }) => {
    let fail = true;
    const sent = await mockApi(page, { fail: (request) => fail && request.method() === 'PUT' });
    await page.goto(path + '#/monitors?configuration=SchedulerDemo&q=pipe');
    const card = page.getByRole('listitem').filter({ hasText: 'Parity pipe exception' });
    await expect(page.getByText('1 of 2 monitors')).toBeVisible();
    await card.getByRole('button', { name: 'Edit' }).click();
    await card.getByRole('checkbox', { name: 'MAIL' }).check();
    await card.getByRole('button', { name: 'Save' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit monitor' });
    await expect(dialog).toContainText('MAIL');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(card.getByRole('alert')).toContainText('Editing the monitor failed (500)');
    await expect(card.getByRole('checkbox', { name: 'MAIL' })).toBeChecked();
    expect(sent[0].postDataJSON()).toEqual({
      action: 'edit',
      name: 'Parity pipe exception',
      type: 'FUNCTIONAL',
      destinations: ['MAIL'],
    });
    fail = false;
    await card.getByRole('button', { name: /Delete trigger .*/ }).click();
    const remove = page.getByRole('dialog', { name: 'Delete trigger' });
    await expect(remove).toContainText('Alarm · CRITICAL — Pipe Exception — 3× within 600 s');
    await remove.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].method()).toBe('DELETE');
    expect(decodeURIComponent(new URL(sent[1].url()).pathname)).toMatch(
      /\/configurations\/SchedulerDemo\/monitors\/Parity pipe exception\/triggers\/0$/,
    );
  });

  test('adds a trigger with threshold validation and source filter keyed by adapter', async ({
    page,
  }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/monitors?configuration=SchedulerDemo');
    await page.getByRole('link', { name: 'Add trigger to Parity pipe exception' }).click();
    await expect(page).toHaveURL(
      /#\/monitors\/Parity%20pipe%20exception\/triggers\/new\?configuration=SchedulerDemo$/,
    );
    await expect(page.getByText('Configuration SchedulerDemo')).toBeVisible();
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByText('Choose at least one event.')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Pipe Exception' }).check();
    await page.getByLabel('Threshold (count)', { exact: true }).fill('5');
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByText('Threshold and period belong together')).toBeVisible();
    await page.getByLabel('Period (seconds)', { exact: true }).fill('300');
    await page.getByRole('radio', { name: 'By source' }).check();
    await page.getByRole('checkbox', { name: 'OrderProcessor / Validate' }).check();
    await page.getByRole('button', { name: 'Add' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add Trigger' });
    await expect(dialog).toContainText('Parity pipe exception');
    await expect(dialog).toContainText('5× within 300 s');
    await expect(dialog).toContainText('Sources: OrderProcessor / Validate');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(page).toHaveURL(
      /#\/monitors\?configuration=SchedulerDemo&q=Parity%20pipe%20exception$/,
    );
    expect(decodeURIComponent(new URL(sent[0].url()).pathname)).toMatch(
      /\/configurations\/SchedulerDemo\/monitors\/Parity pipe exception\/triggers$/,
    );
    expect(sent[0].postDataJSON()).toEqual({
      type: 'ALARM',
      events: ['Pipe Exception'],
      severity: 'WARNING',
      threshold: 5,
      period: 300,
      filter: 'SOURCE',
      sources: { OrderProcessor: ['Validate'] },
    });
  });

  test('creates a monitor in the configuration from the URL after confirmation', async ({
    page,
  }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/monitors?configuration=SchedulerDemo');
    await page.getByRole('link', { name: 'Add Monitor' }).click();
    await expect(page.getByLabel('Configuration', { exact: true })).toHaveValue('SchedulerDemo');
    await page.getByLabel('Name', { exact: true }).fill('HAL 9000');
    await page.getByRole('button', { name: 'Add' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add Monitor' });
    await expect(dialog).toContainText('HAL 9000');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(page).toHaveURL(/configuration=SchedulerDemo&q=HAL%209000/);
    expect(sent[0].postDataJSON()).toEqual({ name: 'HAL 9000' });
  });

  test('read-only role cannot raise, edit or delete and cannot open trigger routes', async ({
    page,
  }) => {
    await mockApi(page, { links: READ });
    await page.goto(path + '#/monitors?configuration=SchedulerDemo');
    const card = page.getByRole('listitem').filter({ hasText: 'Parity pipe exception' });
    await expect(card.getByRole('button', { name: 'Raise alarm' })).toBeDisabled();
    await expect(card.getByRole('button', { name: 'Edit' })).toBeDisabled();
    await expect(card.getByRole('link', { name: /Add Trigger/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Add Monitor' })).toHaveCount(0);
    await page.goto(
      path + '#/monitors/Parity%20pipe%20exception/triggers/0?configuration=SchedulerDemo',
    );
    await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  });
});

test.describe('search and navigation', () => {
  test('task: open a job via Ctrl/Cmd+K by its old page name and job name', async ({ page }) => {
    await mockApi(page);
    await page.goto(path + '#/status');
    await page.keyboard.press('ControlOrMeta+k');
    const field = page.getByRole('combobox', { name: 'Search page, configuration or adapter' });
    await field.fill('Schedules');
    await expect(page.getByRole('option').first()).toContainText('Scheduler');
    await field.fill('Database probe');
    const option = page.getByRole('option', { name: /Database probe/ });
    await expect(option).toContainText('Job · ParityDb');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/scheduler\?group=ParityDb&q=Database(\+|%20)probe$/);
    await expect(page.getByText('1 of 3 jobs')).toBeVisible();
  });

  test('task: reach Monitors via Ctrl/Cmd+K and via the related link from Scheduler', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(path + '#/status');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Monitoring');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Monitors', level: 1 })).toBeVisible();
    await expect(page).toHaveURL(/configuration=MessagesDemo/);
    await page.getByRole('main').getByRole('link', { name: 'Scheduler', exact: true }).click();
    await page
      .getByRole('navigation', { name: 'Related' })
      .getByRole('link', { name: 'Monitors' })
      .click();
    await expect(page.getByRole('heading', { name: 'Monitors', level: 1 })).toBeVisible();
  });
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('scheduler, monitors and the trigger form fit 390px without horizontal scrolling', async ({
    page,
  }) => {
    await mockApi(page);
    for (const route of [
      '#/scheduler',
      '#/monitors?configuration=SchedulerDemo',
      '#/monitors/Parity%20pipe%20exception/triggers/0?configuration=SchedulerDemo',
      '#/scheduler/new',
    ]) {
      await page.goto(path + route);
      await expect(page.locator('h1').last()).toBeVisible();
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, route).toBeLessThanOrEqual(0);
    }
  });
});
