import { expect, Page, test } from '@playwright/test';
import { a11yViolations } from './a11y';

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

test('grouped menu: Testen, Foutopsporing and Beheer are one click away, in fixed order', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  const menu = page.getByRole('navigation', { name: 'Hoofdmenu' });
  await expect(menu.getByRole('heading', { level: 2 })).toHaveText([
    'Overzicht',
    'Testen',
    'Foutopsporing',
  ]);
  await expect(menu.getByRole('region', { name: 'Testen' }).getByRole('link')).toHaveText([
    /^Pipeline testen\s*Test a PipeLine$/,
    /^ServiceListener testen/,
    'Larva',
    'Ladybug',
  ]);
  // Old English names are visible as subtitle.
  await expect(menu.getByRole('link', { name: /Berichtopslag/ })).toContainText(
    'Ibisstore Summary',
  );
  // Rail: shortcuts straight to the tasks.
  const rail = page.getByRole('navigation', { name: 'Snelkoppelingen', exact: true });
  await expect(rail.getByRole('link')).toHaveCount(6);
  await rail.getByRole('link', { name: 'Ladybug' }).click();
  await expect(page).toHaveURL(/#\/testing\/ladybug$/);
  // Longest match: only Ladybug is current, not the Testen-overzicht.
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(menu.getByRole('link', { name: 'Ladybug' })).toHaveAttribute('aria-current', 'page');
  // Overig opens when the current page lives there.
  await page.goto(path + '#/advanced');
  await expect(page.locator('details.nav-group--other')).toHaveAttribute('open', '');
});

test('observer sees no tester-only items in menu, rail or shortcuts', async ({ page }) => {
  await mockApi(page, OBSERVER);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Pipeline testen/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /JDBC/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Testen/ })).toHaveCount(0);
});

test('status header: KPIs, state chart, attention list and shortcuts from loaded data', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await mockApi(page);
  await page.goto(path + '#/status');
  const overview = page.getByRole('region', { name: 'Samenvatting' });
  await expect(overview.getByText('Berichten verwerkt')).toBeVisible();
  await expect(overview).toContainText('1.240');
  await expect(overview.getByRole('link', { name: /In foutopslag\s*3/ })).toHaveAttribute(
    'href',
    '#/ibisstore-summary',
  );
  const chart = overview.getByRole('figure', { name: 'Toestand van adapters' });
  await expect(chart.getByRole('group')).toHaveAttribute('aria-label', /2 actief.*1 fout/);
  await chart.getByRole('link', { name: 'Orders · Fout: 1 adapters' }).click();
  await expect(page).toHaveURL(
    /configuration=Orders.*state=attention|state=attention.*configuration=Orders/,
  );
  await page.goto(path + '#/status');
  const attention = overview.getByRole('heading', { name: 'Aandacht nodig' }).locator('..');
  await expect(attention.getByRole('listitem').first()).toContainText('Invoice');
  await expect(attention.getByRole('link', { name: 'Foutopslag 3 van Invoice' })).toHaveAttribute(
    'href',
    '#/Payments/adapters/Invoice/receivers/InvoiceIn/stores/Error',
  );
  await expect(page.getByRole('link', { name: 'Testen Invoice' }).first()).toHaveAttribute(
    'href',
    '#/test-pipeline?configuration=Payments&adapter=Invoice',
  );
  // An adapter in error opens its details without changing the URL.
  await expect(page.getByRole('button', { name: 'Details sluiten' })).toHaveCount(1);
  expect(requests.filter((p) => p.endsWith('/statistics'))).toEqual([]);
  // Table alternative for the chart.
  await chart.getByRole('button', { name: 'Toon als tabel' }).click();
  await expect(chart.getByRole('table')).toContainText('Payments');
});

test('adapter statistics: charts with captions, tooltips by keyboard and table toggle', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + '#/Payments/adapter/Invoice/statistics');
  const hourly = page.getByRole('figure', { name: /Ontvangen per uur van de dag/ });
  await expect(hourly).toContainText('Per uur van de dag sinds start (UTC)');
  await expect(hourly).not.toContainText(/24 uur|laatste/i);
  const durations = page.getByRole('figure', { name: /Duur per pipe/ });
  await expect(durations.getByRole('img')).toHaveCount(2);
  await durations.getByRole('img').first().focus();
  await expect(durations.locator('.wf-chart__tip')).toHaveText(/Validate: 4 ms/);
  await page.getByRole('button', { name: 'Traagste eerst' }).click();
  await expect(durations.getByRole('img').first()).toHaveAttribute('aria-label', /^Store/);
  await durations.getByRole('button', { name: 'Toon als tabel' }).click();
  await expect(durations.getByRole('table')).toContainText('100 ms');
  for (const figure of await page.getByRole('figure').all()) {
    await expect(figure.locator('figcaption')).not.toBeEmpty();
    await expect(figure.getByRole('button', { name: 'Toon als tabel' })).toBeVisible();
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
  await expect(page.getByText('Nog geen berichten verwerkt.').first()).toBeVisible();
  await expect(page.getByRole('figure')).toHaveCount(0);
});

test('/statistics compares all adapters without per-adapter calls', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await mockApi(page, OBSERVER);
  await page.goto(path + '#/statistics');
  await expect(page.getByRole('heading', { name: 'Statistieken', level: 1 })).toBeVisible();
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows.nth(1)).toContainText('Invoice');
  await page.getByRole('button', { name: 'Meest verwerkt' }).click();
  await expect(page).toHaveURL(/sort=verwerkt/);
  await expect(rows.nth(1)).toContainText('Echo');
  await page.getByRole('link', { name: 'Echo' }).click();
  await expect(page).toHaveURL(/#\/Payments\/adapter\/Echo\/statistics/);
  expect(requests.filter((p) => /\/adapters\/[^/]+\/statistics$/.test(p))).toHaveLength(1);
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
  await expect(page.getByLabel('Configuratie', { exact: true })).toHaveValue('Payments');
  await expect(page.getByLabel('Adapter', { exact: true })).toHaveValue('Echo');
  const recent = page.getByRole('navigation', { name: 'Recent getest' });
  await recent.getByRole('link', { name: /Invoice/ }).click();
  await expect(page).toHaveURL(/configuration=Payments&adapter=Invoice/);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('group', { name: 'Recent' }).getByRole('option')).toHaveText(
    /Pipeline testen · Invoice/,
  );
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
    const toggle = page.getByRole('button', { name: 'Menu' });
    await expect(page.getByRole('navigation', { name: 'Hoofdmenu' })).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const box = await page
      .getByRole('navigation', { name: 'Hoofdmenu' })
      .getByRole('link', { name: /Logging/ })
      .boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await page
      .getByRole('navigation', { name: 'Hoofdmenu' })
      .getByRole('link', { name: /Logging/ })
      .click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});
