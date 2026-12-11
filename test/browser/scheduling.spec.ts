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
          description: 'Zelfde naam, andere groep',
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
      page.getByText(/Je browser staat op America\/New_York \(UTC-05:00\)/),
    ).toBeVisible();
    // 02:00 UTC is 03:00 servertijd; de browser (New York) zou 21:00 tonen.
    await expect(page.getByRole('row', { name: /SchedulerDemo/ })).toContainText(
      '11 dec 2026, 03:00:00',
    );
    await expect(page.getByText('21:00:00')).toHaveCount(0);

    await page.getByLabel('Jobgroep', { exact: true }).selectOption('ParityDb');
    await page.getByLabel('Zoek job, groep of schema', { exact: true }).fill('nightly');
    await expect(page).toHaveURL(/group=ParityDb/);
    await expect(page).toHaveURL(/q=nightly/);
    await page.reload();
    await expect(page.getByText('1 van 3 jobs')).toBeVisible();
    const row = page.getByRole('row', { name: /Parity nightly ping/ });
    await expect(row).toContainText('ParityDb');
    await row.getByRole('button', { name: 'Acties voor Parity nightly ping' }).click();
    await page.getByRole('menuitem', { name: 'Pauzeren' }).click();
    const dialog = page.getByRole('dialog', { name: 'Job pauzeren' });
    await expect(dialog).toContainText('Parity nightly ping');
    await expect(dialog).toContainText('ParityDb');
    await expect(dialog).toContainText('cron 0 15 4 * * ?');
    await dialog.getByRole('button', { name: 'Pauzeren' }).click();
    await expect(
      page.getByText('Job “Parity nightly ping” (ParityDb) is gepauzeerd.'),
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
    await page.getByRole('button', { name: 'Acties voor Database probe' }).click();
    await page.getByRole('menuitem', { name: 'Hervatten' }).click();
    await page
      .getByRole('dialog', { name: 'Job hervatten' })
      .getByRole('button', { name: 'Hervatten' })
      .click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].postDataJSON()).toEqual({ action: 'resume' });

    await page.goto(path + '#/scheduler?group=SchedulerDemo');
    await page.getByRole('button', { name: 'Acties voor Parity nightly ping' }).click();
    await expect(page.getByRole('menuitem', { name: /Verwijderen/ })).toBeDisabled();
    await expect(page.getByRole('menuitem', { name: /Wijzigen/ })).toBeDisabled();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Scheduler pauzeren' }).click();
    const dialog = page.getByRole('dialog', { name: 'Scheduler pauzeren' });
    await expect(dialog).toContainText('FF-Scheduler');
    await expect(dialog).toContainText('Europe/Amsterdam');
    await dialog.getByRole('button', { name: 'Annuleren' }).click();
    expect(sent).toHaveLength(1);
    await page.getByRole('button', { name: 'Scheduler pauzeren' }).click();
    await page
      .getByRole('dialog', { name: 'Scheduler pauzeren' })
      .getByRole('button', { name: 'Pauzeren' })
      .click();
    await expect.poll(() => sent.length).toBe(2);
    expect(new URL(sent[1].url()).pathname).toMatch(/\/iaf\/api\/schedules$/);
    expect(sent[1].postDataJSON()).toEqual({ action: 'pause' });
  });

  test('read-only role sees disabled actions with a reason and no add button', async ({ page }) => {
    const sent = await mockApi(page, { links: READ });
    await page.goto(path + '#/scheduler');
    await expect(page.getByRole('button', { name: 'Scheduler pauzeren' })).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Job toevoegen' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Acties voor Database probe' }).click();
    await expect(page.getByRole('menuitem', { name: /Nu uitvoeren/ })).toBeDisabled();
    await expect(page.getByRole('menuitem', { name: /Nu uitvoeren/ })).toContainText(
      'Jouw rol mag jobs niet bedienen.',
    );
    await page.goto(path + '#/scheduler/new');
    await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
    await page.goto(path + '#/scheduler/edit/ParityDb/Database%20probe');
    await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
    expect(sent).toHaveLength(0);
  });

  test('validates a new job, confirms the concrete job and keeps values after a server error', async ({
    page,
  }) => {
    let fail = true;
    const sent = await mockApi(page, { fail: () => fail });
    await page.goto(path + '#/scheduler');
    await page.getByRole('link', { name: 'Job toevoegen' }).click();
    await expect(page.getByRole('heading', { name: 'Job toevoegen' })).toBeVisible();
    await page.getByRole('button', { name: 'Toevoegen' }).click();
    await expect(page.getByText('Geef de job een naam.')).toBeVisible();
    await expect(page.getByText('Vul een cronexpressie of een interval in.')).toBeVisible();
    await expect(page.getByLabel('Naam', { exact: true })).toBeFocused();

    await page.getByLabel('Naam', { exact: true }).fill('Morning ping');
    await page.getByLabel('Jobgroep', { exact: true }).fill('ParityDb');
    await page.getByLabel('Configuratie', { exact: true }).selectOption('SchedulerDemo');
    await page.getByLabel('Adapter', { exact: true }).selectOption('ScheduledPing');
    await expect(page.getByLabel('Listener', { exact: true })).toHaveValue('SchedulerDemoPing');
    await page.getByLabel('Cronexpressie', { exact: true }).fill('0 0 7 * * ?');
    await expect(page.getByText(/servertijd Europe\/Amsterdam/)).toBeVisible();
    await page.getByLabel('Bericht', { exact: true }).fill('<ping/>');
    await page.getByRole('button', { name: 'Toevoegen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Job toevoegen' });
    await expect(dialog).toContainText('Morning ping');
    await expect(dialog).toContainText('SchedulerDemo');
    await expect(dialog).toContainText('cron 0 0 7 * * ? (Europe/Amsterdam (UTC+01:00))');
    await dialog.getByRole('button', { name: 'Toevoegen' }).click();
    await expect(page.getByRole('alert')).toContainText(
      'Job toevoegen is mislukt (500): CronExpression is invalid',
    );
    await expect(page.getByLabel('Naam', { exact: true })).toHaveValue('Morning ping');
    await expect(page.getByLabel('Cronexpressie', { exact: true })).toHaveValue('0 0 7 * * ?');
    await expect(page.getByLabel('Bericht', { exact: true })).toHaveValue('<ping/>');

    fail = false;
    await page.getByRole('button', { name: 'Toevoegen' }).click();
    await page
      .getByRole('dialog', { name: 'Job toevoegen' })
      .getByRole('button', { name: 'Toevoegen' })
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
    await page.getByRole('button', { name: 'Acties voor Database probe' }).click();
    await page.getByRole('menuitem', { name: 'Wijzigen' }).click();
    await expect(page).toHaveURL(/#\/scheduler\/edit\/ParityDb\/Database%20probe$/);
    await expect(page.getByLabel('Naam', { exact: true })).toHaveValue('Database probe');
    await expect(page.getByLabel('Naam', { exact: true })).toHaveAttribute('readonly', '');
    await expect(page.getByLabel('Interval (ms)', { exact: true })).toHaveValue('3600000');
    await expect(page.getByText('elke 1 uur')).toBeVisible();
    await page.getByLabel('Interval (ms)', { exact: true }).fill('1800000');
    await page.getByRole('button', { name: 'Wijzigen' }).click();
    await page
      .getByRole('dialog', { name: 'Job wijzigen' })
      .getByRole('button', { name: 'Wijzigen' })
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
    await expect(page.getByRole('link', { name: /XML exporteren/ })).toHaveAttribute(
      'href',
      /\/iaf\/api\/configurations\/SchedulerDemo\/monitors\?xml=true$/,
    );
    await expect(raised).toContainText('ScheduledPing / ScheduledPingReceiver');
    await expect(raised).toContainText('10 dec 2026, 08:30:00');
    await expect(raised.getByRole('button', { name: 'Verwijderen', exact: true })).toBeDisabled();
    await raised.getByRole('button', { name: 'Alarm wissen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Alarm wissen' });
    await expect(dialog).toContainText('SchedulerDemo');
    await expect(dialog).toContainText('Parity receiver shutdown');
    await expect(dialog).toContainText('PARITY_LOG');
    await dialog.getByRole('button', { name: 'Alarm wissen' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(decodeURIComponent(new URL(sent[0].url()).pathname)).toMatch(
      /\/configurations\/SchedulerDemo\/monitors\/Parity receiver shutdown$/,
    );
    expect(sent[0].postDataJSON()).toEqual({ action: 'clear' });

    await page.getByLabel('Configuratie', { exact: true }).selectOption('MessagesDemo');
    await expect(page).toHaveURL(/configuration=MessagesDemo/);
    await expect(page.getByText('Deze configuratie heeft geen monitors.')).toBeVisible();
  });

  test('edits destinations, keeps the draft after a failure and deletes a trigger', async ({
    page,
  }) => {
    let fail = true;
    const sent = await mockApi(page, { fail: (request) => fail && request.method() === 'PUT' });
    await page.goto(path + '#/monitors?configuration=SchedulerDemo&q=pipe');
    const card = page.getByRole('listitem').filter({ hasText: 'Parity pipe exception' });
    await expect(page.getByText('1 van 2 monitors')).toBeVisible();
    await card.getByRole('button', { name: 'Wijzigen' }).click();
    await card.getByRole('checkbox', { name: 'MAIL' }).check();
    await card.getByRole('button', { name: 'Wijzigen' }).last().click();
    const dialog = page.getByRole('dialog', { name: 'Monitor wijzigen' });
    await expect(dialog).toContainText('MAIL');
    await dialog.getByRole('button', { name: 'Wijzigen' }).click();
    await expect(card.getByRole('alert')).toContainText('Monitor wijzigen is mislukt (500)');
    await expect(card.getByRole('checkbox', { name: 'MAIL' })).toBeChecked();
    expect(sent[0].postDataJSON()).toEqual({
      action: 'edit',
      name: 'Parity pipe exception',
      type: 'FUNCTIONAL',
      destinations: ['MAIL'],
    });
    fail = false;
    await card.getByRole('button', { name: /Trigger .* verwijderen/ }).click();
    const remove = page.getByRole('dialog', { name: 'Trigger verwijderen' });
    await expect(remove).toContainText('Alarm · CRITICAL — Pipe Exception — 3× binnen 600 s');
    await remove.getByRole('button', { name: 'Verwijderen' }).click();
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
    await page.getByRole('link', { name: 'Trigger toevoegen aan Parity pipe exception' }).click();
    await expect(page).toHaveURL(
      /#\/monitors\/Parity%20pipe%20exception\/triggers\/new\?configuration=SchedulerDemo$/,
    );
    await expect(page.getByText('Configuratie SchedulerDemo')).toBeVisible();
    await page.getByRole('button', { name: 'Toevoegen' }).click();
    await expect(page.getByText('Kies minstens één event.')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Pipe Exception' }).check();
    await page.getByLabel('Drempel (aantal)', { exact: true }).fill('5');
    await page.getByRole('button', { name: 'Toevoegen' }).click();
    await expect(page.getByText('Drempel en periode horen samen')).toBeVisible();
    await page.getByLabel('Periode (seconden)', { exact: true }).fill('300');
    await page.getByRole('radio', { name: 'Per bron' }).check();
    await page.getByRole('checkbox', { name: 'OrderProcessor / Validate' }).check();
    await page.getByRole('button', { name: 'Toevoegen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Trigger toevoegen' });
    await expect(dialog).toContainText('Parity pipe exception');
    await expect(dialog).toContainText('5× binnen 300 s');
    await expect(dialog).toContainText('Bronnen: OrderProcessor / Validate');
    await dialog.getByRole('button', { name: 'Toevoegen' }).click();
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
    await page.getByRole('link', { name: 'Monitor toevoegen' }).click();
    await expect(page.getByLabel('Configuratie', { exact: true })).toHaveValue('SchedulerDemo');
    await page.getByLabel('Naam', { exact: true }).fill('HAL 9000');
    await page.getByRole('button', { name: 'Toevoegen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Monitor toevoegen' });
    await expect(dialog).toContainText('HAL 9000');
    await dialog.getByRole('button', { name: 'Toevoegen' }).click();
    await expect(page).toHaveURL(/configuration=SchedulerDemo&q=HAL%209000/);
    expect(sent[0].postDataJSON()).toEqual({ name: 'HAL 9000' });
  });

  test('read-only role cannot raise, edit or delete and cannot open trigger routes', async ({
    page,
  }) => {
    await mockApi(page, { links: READ });
    await page.goto(path + '#/monitors?configuration=SchedulerDemo');
    const card = page.getByRole('listitem').filter({ hasText: 'Parity pipe exception' });
    await expect(card.getByRole('button', { name: 'Alarm activeren' })).toBeDisabled();
    await expect(card.getByRole('button', { name: 'Wijzigen' })).toBeDisabled();
    await expect(card.getByRole('link', { name: /Trigger toevoegen/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Monitor toevoegen' })).toHaveCount(0);
    await page.goto(
      path + '#/monitors/Parity%20pipe%20exception/triggers/0?configuration=SchedulerDemo',
    );
    await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
  });
});

test.describe('search and navigation', () => {
  test('task: open a job via Ctrl/Cmd+K by its old page name and job name', async ({ page }) => {
    await mockApi(page);
    await page.goto(path + '#/status');
    await page.keyboard.press('ControlOrMeta+k');
    const field = page.getByRole('combobox', { name: 'Zoek pagina, configuratie of adapter' });
    await field.fill('Schedules');
    await expect(page.getByRole('option').first()).toContainText('Scheduler');
    await field.fill('Database probe');
    const option = page.getByRole('option', { name: /Database probe/ });
    await expect(option).toContainText('Job · ParityDb');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/scheduler\?group=ParityDb&q=Database(\+|%20)probe$/);
    await expect(page.getByText('1 van 3 jobs')).toBeVisible();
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
      .getByRole('navigation', { name: 'Verwant' })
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
