import { expect, Page, test } from '@playwright/test';
import { a11yViolations } from './a11y';
import { pick } from './ff';

const path = '/iaf/gui/';

const OBSERVER = ['getAdapters', 'getLogDirectory', 'getServiceListeners', 'getAdapterStatistics'];
const TESTER = [
  ...OBSERVER,
  'testPipeLine',
  'browseMessages',
  'browseMessage',
  'getIbisStoreSummary',
  'executeJdbcQuery',
];

const adapters = {
  'Payments/Echo': {
    configuration: 'Payments',
    name: 'Echo',
    state: 'started',
    configured: true,
    started: true,
    messagesProcessed: 1200,
    messagesInError: 0,
    receivers: [{ name: 'EchoIn', state: 'started' }],
  },
  'Payments/Invoice': {
    configuration: 'Payments',
    name: 'Invoice',
    state: 'started',
    configured: true,
    started: true,
    messagesProcessed: 40,
    messagesInError: 7,
    errorStoreMessageCount: 3,
    receivers: [
      {
        name: 'InvoiceIn',
        state: 'started',
        transactionalStores: { ERROR: { name: 'Error', numberOfMessages: 3 } },
      },
    ],
  },
  'Orders/Broken': {
    configuration: 'Orders',
    name: 'Broken',
    state: 'error',
    configured: true,
    started: false,
    messagesProcessed: 0,
    messagesInError: 0,
    receivers: [],
  },
};

const statistics = {
  totalMessageProccessingTime: { name: 'Invoice', count: 40, avg: 25.5, min: 2, max: 105 },
  pipeline: { processed: 40, inError: 7, inProcess: 0 },
  durationPerPipe: [
    { name: 'Validate', count: 40, avg: 4, min: 1, max: 9 },
    { name: 'Store', count: 40, avg: 20, min: 5, max: 100 },
  ],
  sizePerPipe: [{ name: 'PipeLine', count: 40, avg: 30000, min: 0, max: 50000 }],
  waitTimePerPipe: [],
  receivers: [{ name: 'InvoiceIn', messagesReceived: 40, messagesRejected: 2, messagesRetried: 1 }],
  hourly: Array.from({ length: 24 }, (_, hour) => ({
    time: String(hour).padStart(2, '0') + ':00',
    count: hour === 9 ? 30 : hour === 21 ? 10 : 0,
  })),
};

function mockApi(page: Page, permissions: string[] = TESTER, stats: object = statistics) {
  return page.route('**/iaf/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/server/info'))
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'tester',
        },
      });
    if (url.pathname.endsWith('/server/configurations'))
      return route.fulfill({
        json: [
          { name: 'Payments', state: 'STARTED' },
          { name: 'Orders', state: 'STARTED' },
        ],
      });
    if (url.pathname.endsWith('/statistics')) return route.fulfill({ json: stats });
    if (url.pathname.endsWith('/adapters')) return route.fulfill({ json: adapters });
    if (url.pathname.endsWith('/securityitems'))
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisTester', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: permissions.map((name) => ({ name, roles: ['IbisTester'] })) },
      });
    return route.fulfill({ status: 404 });
  });
}

test('grouped menu: Testing, Troubleshooting and Management are one click away, in fixed order', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  const menu = page.getByRole('navigation', { name: 'Main menu' });
  await expect(menu.getByRole('heading', { level: 2 })).toHaveText([
    'Overview',
    'Testing',
    'Troubleshooting',
    // Console Settings staat voor iedere rol onder Management.
    'Management',
    'Other',
  ]);
  await expect(menu.getByRole('region', { name: 'Testing' }).getByRole('link')).toHaveText([
    /^Test a PipeLine\s*$/,
    /^Test Service Listener/,
    'Larva',
    'Ladybug',
  ]);
  // Upstream names are the menu labels; no item repeats its name as a subtitle.
  await expect(menu.getByRole('link', { name: 'Ibisstore Summary', exact: true })).toBeVisible();
  await expect(menu.locator('.nav-legacy')).toHaveCount(0);
  // No icon rail: Console Settings and Sign out sit at the bottom of the menu panel.
  await expect(page.getByRole('navigation', { name: 'Shortcuts', exact: true })).toHaveCount(0);
  await expect(page.locator('.rail')).toHaveCount(0);
  const footer = page.getByRole('navigation', { name: 'Console', exact: true });
  await expect(footer.getByRole('link')).toHaveText(['Sign out']);
  // The yellow logo tile stays square.
  const tile = await page.locator('.sidebar .brand-mark').boundingBox();
  expect(Math.round(tile!.width)).toBe(Math.round(tile!.height));
  await menu.getByRole('link', { name: 'Ladybug', exact: true }).click();
  await expect(page).toHaveURL(/#\/testing\/ladybug$/);
  // Longest match: only Ladybug is current, not the Testing Overview.
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(menu.getByRole('link', { name: 'Ladybug', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  // Other is a regular group: never collapsed or empty, its items always listed.
  const other = menu.getByRole('region', { name: 'Other' });
  await expect(other.getByRole('link')).not.toHaveCount(0);
  await expect(other.getByRole('link', { name: 'Advanced' })).toBeVisible();
  await expect(page.locator('details.nav-group--other')).toHaveCount(0);
});

test('observer sees no tester-only items in menu, rail or shortcuts', async ({ page }) => {
  await mockApi(page, OBSERVER);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Test a PipeLine/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /JDBC/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Execute Query|Send Message/ })).toHaveCount(0);
});

test('status header: KPIs, state chart, attention list and shortcuts from loaded data', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await mockApi(page);
  await page.goto(path + '#/status');
  const overview = page.getByRole('region', { name: 'Summary' });
  await expect(overview.getByText('Messages processed')).toBeVisible();
  await expect(overview).toContainText('1,240');
  await expect(overview.getByRole('link', { name: /In error store\s*3/ })).toHaveAttribute(
    'href',
    '#/ibisstore-summary',
  );
  const chart = overview.getByRole('figure', { name: 'Adapter states' });
  await expect(chart.getByRole('group')).toHaveAttribute('aria-label', /2 started.*1 error/);
  await chart.getByRole('link', { name: 'Orders · Error: 1 adapters' }).click();
  await expect(page).toHaveURL(
    /configuration=Orders.*state=attention|state=attention.*configuration=Orders/,
  );
  await page.goto(path + '#/status');
  const attention = overview.getByRole('heading', { name: 'Needs attention' }).locator('..');
  await expect(attention.getByRole('listitem').first()).toContainText('Invoice');
  await expect(attention.getByRole('link', { name: 'Error store 3 of Invoice' })).toHaveAttribute(
    'href',
    '#/Payments/adapters/Invoice/receivers/InvoiceIn/stores/Error',
  );
  await expect(page.getByRole('link', { name: 'Test Invoice' }).first()).toHaveAttribute(
    'href',
    '#/test-pipeline?configuration=Payments&adapter=Invoice',
  );
  // One compact row per adapter; no detail panel opens by itself.
  await expect(
    page
      .getByTestId('adapter-table')
      .getByRole('row', { name: /Invoice/ })
      .first(),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Close details/ })).toHaveCount(0);
  expect(requests.filter((p) => p.endsWith('/statistics'))).toEqual([]);
  // Table alternative for the chart.
  await chart.getByRole('button', { name: 'Show as table' }).click();
  await expect(chart.getByRole('table')).toContainText('Payments');
});

test('adapter statistics: charts with captions, tooltips by keyboard and table toggle', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + '#/Payments/adapter/Invoice/statistics');
  const hourly = page.getByRole('figure', { name: /Received per hour of the day/ });
  await expect(hourly).toContainText('Per hour of the day since start (UTC)');
  await expect(hourly).not.toContainText(/24 hours|last/i);
  const durations = page.getByRole('figure', { name: /Duration per pipe/ });
  await expect(durations.getByRole('img')).toHaveCount(2);
  await durations.getByRole('img').first().focus();
  await expect(durations.locator('.wf-chart__tip')).toHaveText(/Validate: 4 ms/);
  await pick(page.getByRole('radio', { name: 'Slowest first' }));
  await expect(durations.getByRole('img').first()).toHaveAttribute('aria-label', /^Store/);
  await durations.getByRole('button', { name: 'Show as table' }).click();
  await expect(durations.getByRole('table')).toContainText('100 ms');
  for (const figure of await page.getByRole('figure').all()) {
    await expect(figure.locator('figcaption')).not.toBeEmpty();
    await expect(figure.getByRole('button', { name: 'Show as table' })).toBeVisible();
  }
  expect(await a11yViolations(page)).toEqual([]);
});

test('adapter statistics without messages show text instead of empty charts', async ({ page }) => {
  await mockApi(page, TESTER, {
    totalMessageProccessingTime: { count: 0 },
    pipeline: { processed: 0, inError: 0 },
    durationPerPipe: [],
    sizePerPipe: [],
    waitTimePerPipe: [],
    receivers: [],
    hourly: [],
  });
  await page.goto(path + '#/Payments/adapter/Echo/statistics');
  await expect(page.getByText('No messages processed yet.').first()).toBeVisible();
  await expect(page.getByRole('figure')).toHaveCount(0);
});

test('/statistics compares all adapters without per-adapter calls', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await mockApi(page, OBSERVER);
  await page.goto(path + '#/statistics');
  await expect(page.getByRole('heading', { name: 'Statistics', level: 1 })).toBeVisible();
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows.nth(1)).toContainText('Invoice');
  await pick(page.getByRole('radio', { name: 'Most processed' }));
  await expect(page).toHaveURL(/sort=processed/);
  await expect(rows.nth(1)).toContainText('Echo');
  await page.getByRole('link', { name: 'Echo' }).click();
  await expect(page).toHaveURL(/#\/Payments\/adapter\/Echo\/statistics/);
  await expect
    .poll(() => requests.filter((p) => /\/adapters\/[^/]+\/statistics$/.test(p)).length)
    .toBe(1);
});

test('test pipeline is prefilled from the URL and remembers recent targets', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() =>
    localStorage.setItem(
      'frank-console:recent-test-targets',
      JSON.stringify([{ configuration: 'Payments', adapter: 'Invoice', time: 1 }]),
    ),
  );
  await page.goto(path + '#/test-pipeline?configuration=Payments&adapter=Echo');
  await expect(page.getByRole('combobox', { name: /Configuration$/ })).toContainText('Payments');
  await expect(page.getByRole('combobox', { name: /Adapter$/ })).toContainText('Echo');
  const recent = page.getByRole('navigation', { name: 'Recently tested' });
  await recent.getByRole('link', { name: /Invoice/ }).click();
  await expect(page).toHaveURL(/configuration=Payments&adapter=Invoice/);
  await page.keyboard.press('ControlOrMeta+k');
  // Recent bezocht, nieuwste eerst; het geteste doel staat er niet dubbel in.
  await expect(page.getByRole('group', { name: 'Recent' }).getByRole('option')).toHaveText([
    /Test a PipeLine · Invoice/,
    /Test a PipeLine · Echo/,
  ]);
});

test.describe('390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('status, statistics and menu fit without horizontal page scroll', async ({ page }) => {
    await mockApi(page);
    for (const route of ['#/status', '#/Payments/adapter/Invoice/statistics', '#/statistics']) {
      await page.goto(path + route);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
    // De knop zelf: zolang de lade open is, is de rest van de pagina inert.
    const toggle = page.locator('.topbar button[aria-controls="sidebar"]');
    await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeHidden();
    const logo = await page.getByRole('banner').locator('.brand-mark').boundingBox();
    expect(Math.round(logo!.width)).toBe(Math.round(logo!.height));
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Off-canvas drawer: Escape closes it and returns focus to the menu button.
    await expect(page.getByRole('navigation', { name: 'Console' })).toBeVisible();
    await expect(page.locator('#sidebar')).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('.main-column')).toHaveAttribute('inert', '');
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await toggle.click();
    const box = await page
      .getByRole('navigation', { name: 'Main menu' })
      .getByRole('link', { name: /Logging/ })
      .boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await page
      .getByRole('navigation', { name: 'Main menu' })
      .getByRole('link', { name: /Logging/ })
      .click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});

test.describe('Simple view (default without saved settings)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('Adapter Status is calmer: no charts or shortcut row, tools in a menu, tasks in details', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(path + '#/status');
    await expect(page.locator('html')).toHaveAttribute('data-view', 'simple');
    const overview = page.getByRole('region', { name: 'Summary' });
    await expect(overview.getByText('Messages processed')).toBeVisible();
    await expect(overview.getByRole('figure', { name: 'Adapter states' })).toHaveCount(0);
    // Er is iets mis, dus de lijst Needs attention staat er wel.
    await expect(overview.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Shortcuts to tools' })).toHaveCount(0);
    await expect(page.getByText(/Error messages:/)).toHaveCount(0);
    // Tools staan in het menu.
    await page.getByRole('button', { name: 'Tools for Adapter Status' }).click();
    await expect(page.getByRole('menuitem', { name: 'Test a PipeLine' })).toBeVisible();
    await page.keyboard.press('Escape');
    // Compacte tabel zonder knoppen per rij; taken staan in het detailpaneel.
    await expect(page.getByTestId('kpi-strip')).toBeVisible();
    const table = page.getByTestId('adapter-table');
    await expect(table.getByRole('columnheader')).toHaveText([
      'Adapter',
      'Configuration',
      'State',
      'Processed',
      'Errors',
      'Watch',
    ]);
    await expect(page.getByRole('link', { name: 'Test Echo' })).toHaveCount(0);
    await table.getByRole('button', { name: 'Echo', exact: true }).click();
    const echo = page.getByRole('region', { name: 'Echo' });
    await expect(echo.getByRole('link', { name: 'Test Echo' })).toBeVisible();
  });

  test('Statistics hides the chart in Simple', async ({ page }) => {
    await mockApi(page);
    await page.goto(path + '#/statistics');
    await expect(page.getByRole('heading', { name: 'Statistics', level: 1 })).toBeVisible();
    await expect(page.getByRole('figure', { name: /Most errors per adapter/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'All adapters' })).toBeVisible();
  });
});

test('Advanced keeps charts and shows every column in the table', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  await expect(page.locator('html')).toHaveAttribute('data-view', 'advanced');
  const overview = page.getByRole('region', { name: 'Summary' });
  await expect(overview.getByRole('figure', { name: 'Adapter states' })).toBeVisible();
  await expect(page.getByTestId('adapter-table').getByRole('columnheader')).toContainText([
    'Error store',
    'Receivers',
    'Id',
  ]);
  await page.goto(path + '#/statistics');
  await expect(page.getByRole('figure', { name: /Most errors per adapter/ })).toBeVisible();
});
