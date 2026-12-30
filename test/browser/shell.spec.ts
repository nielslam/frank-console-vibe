import { expect, Page, test } from '@playwright/test';
import { chooseOption } from './ff';

const path = '/iaf/gui/';
const links = ['getAdapters', 'getLogDirectory', 'getFileContent', 'getAllConfigurations'].map(
  (name) => ({
    name,
    roles: ['IbisObserver'],
  }),
);

function currentApi(
  page: Page,
  options: {
    status?: number;
    denyLogging?: boolean;
    adaptersStatus?: number;
    configurations?: { name: string; state: string }[];
    adapters?: Record<string, unknown>;
  } = {},
) {
  return page.route('**/iaf/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 401 });
    if (options.status) return route.fulfill({ status: options.status });
    if (url.pathname.endsWith('/server/info')) {
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'observer',
        },
      });
    }
    if (url.pathname.endsWith('/server/configurations')) {
      return route.fulfill({ json: options.configurations ?? [{ name: 'TX', state: 'STARTED' }] });
    }
    if (url.pathname.endsWith('/adapters')) {
      if (options.adaptersStatus) return route.fulfill({ status: options.adaptersStatus });
      return route.fulfill({ json: options.adapters ?? {} });
    }
    if (url.pathname.endsWith('/securityitems')) {
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisObserver', allowed: true }] } });
    }
    if (url.searchParams.get('allowedRoles') === 'true') {
      return route.fulfill({
        json: {
          links: options.denyLogging
            ? links.filter((link) => !['getLogDirectory', 'getFileContent'].includes(link.name))
            : links,
        },
      });
    }
    return route.abort('failed');
  });
}

test('direct URL, context, navigation, browser Back and keyboard skip', async ({ page }) => {
  await currentApi(page);
  await page.goto(path + '#/status?configuration=TX&adapter=Demo');
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await expect(page.getByText('FrankTest')).toBeVisible();
  await expect(page.getByText('ACC', { exact: true })).toBeVisible();
  await expect(page.getByText('Demo', { exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Logging' })
    .click();
  await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Logging' }),
  ).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await expect(page.getByText('Demo', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/configuration=TX&adapter=Demo/);
});

test('401 stores a local return route and login resumes that route', async ({ page }) => {
  const options: { status?: number } = { status: 401 };
  await currentApi(page, options);
  await page.goto(path + '#/status?configuration=TX');
  await expect(page.getByRole('heading', { name: 'Sign in to Frank!Console' })).toBeVisible();
  await expect(page.getByText(/session has expired/)).toBeVisible();
  await expect(page).toHaveURL(/#\/login$/);
  options.status = undefined;
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await expect(page).toHaveURL(/#\/status\?configuration=TX$/);
  await expect(page.getByRole('combobox', { name: /Configuration$/ })).toContainText('TX');
});

test('hidden navigation and forbidden direct route follow role discovery', async ({ page }) => {
  await currentApi(page, { denyLogging: true });
  await page.goto(path + '#/logging/console/test.log');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Logging' })).toHaveCount(0);
});

test('connection retry and explicit error / unknown routes', async ({ page }) => {
  const options: { status?: number } = { status: 502 };
  await currentApi(page, options);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Connection lost' })).toBeVisible();
  options.status = undefined;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await page.goto(path + '#/error');
  await expect(page.getByRole('heading', { name: 'Error' })).toBeVisible();
  await page.goto(path + '#/unknown');
  await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();
});

test('a backend 403 is shown as access denied', async ({ page }) => {
  await currentApi(page, { status: 403 });
  await page.goto(path + '#/configurations');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in to Frank!Console' })).toHaveCount(0);
});

test('known deep links keep their existing hash path', async ({ page }) => {
  await currentApi(page);
  await page.goto(path + '#/logging/console/test.log');
  await expect(page.getByRole('heading', { name: 'test.log' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Log File');
  await expect(page).toHaveURL(/#\/logging\/console\/test\.log$/);
});

test('browser Back restores the scroll position on the preceding view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 250 });
  await currentApi(page);
  await page.goto(path + '#/status?configuration=TX');
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  const position = await page.evaluate(() => {
    scrollTo(0, 240);
    return scrollY;
  });
  expect(position).toBeGreaterThan(0);
  await page.evaluate(() => {
    location.hash = '#/logging';
  });
  await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(position);
});

test('filters a large list by receiver and attention, bounds rendering, and retains stale results', async ({
  page,
}) => {
  const adapters: Record<string, unknown> = {};
  for (let index = 0; index < 132; index++) {
    const name = `Adapter-${index}`;
    adapters[`TX/${name}`] = {
      configuration: 'TX',
      name,
      state: 'started',
      started: true,
      configured: true,
      receivers: [
        {
          name: index === 103 ? 'UniekeReceiver' : 'NormaleReceiver',
          state: index === 103 ? 'stopped' : 'started',
        },
      ],
    };
  }
  const options: {
    adapters: Record<string, unknown>;
    adaptersStatus?: number;
    configurations: { name: string; state: string }[];
  } = {
    adapters,
    configurations: [
      { name: 'TX', state: 'STARTED' },
      { name: 'Leeg', state: 'STARTED' },
    ],
  };
  await currentApi(page, options);
  await page.goto(path + '#/status');
  await expect(page.getByText('132 adapters found')).toBeVisible();
  const rows = page.getByTestId('adapter-table').locator('tbody tr');
  await expect(rows).toHaveCount(50);
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(rows).toHaveCount(100);
  await page.getByLabel('Search adapter or receiver').fill('UniekeReceiver');
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Adapter-103', exact: true }).click();
  const detail = page.getByRole('region', { name: 'Adapter-103' });
  await expect(detail.getByText('UniekeReceiver')).toBeVisible();
  await expect(detail.getByText('Stopped', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start receiver' })).toHaveCount(0);
  await chooseOption(page, 'State', 'Needs attention');
  await expect(rows).toHaveCount(1);
  options.adaptersStatus = 502;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('may be outdated');
  await expect(page.getByRole('button', { name: 'Adapter-103', exact: true })).toBeVisible();
  await chooseOption(page, 'Configuration', 'Leeg');
  await expect(page.getByText('No adapters found for this selection.')).toBeVisible();
});

const duplicates = {
  configurations: [
    { name: 'PaymentsDemo', state: 'STARTED' },
    { name: 'OrdersDemo', state: 'STARTED' },
  ],
  adapters: Object.fromEntries(
    ['PaymentsDemo', 'OrdersDemo'].map((configuration) => [
      `${configuration}/Echo`,
      {
        configuration,
        name: 'Echo',
        state: 'started',
        started: true,
        configured: true,
        receivers: [{ name: configuration + 'Receiver', state: 'started' }],
        messages: [{ level: 'INFO', message: 'payload-geheim-123', date: 0 }],
      },
    ]),
  ),
};

test('task: open an adapter in a specific configuration via keyboard search', async ({ page }) => {
  await currentApi(page, duplicates);
  await page.goto(path + '#/logging');
  await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const field = page.getByRole('combobox', { name: 'Search page, configuration or adapter' });
  await expect(field).toBeFocused();
  await field.fill('echo');
  const options = page.getByRole('listbox').getByRole('option');
  await expect(options).toHaveCount(2);
  await expect(options.nth(0)).toContainText('OrdersDemo · FrankTest · ACC');
  await expect(options.nth(1)).toContainText('PaymentsDemo · FrankTest · ACC');
  await expect(options.nth(1)).toHaveAttribute('href', /configuration=PaymentsDemo&adapter=Echo/);
  await field.fill('payload-geheim');
  await expect(page.getByText('No results for “payload-geheim”.')).toBeVisible();
  await field.fill('echo');
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  // Adapternamen kunnen spaties bevatten; de IDREF moet daarom los staan van de naam.
  const activeId = await options.nth(1).getAttribute('id');
  expect(activeId).toMatch(/^palette-opt-\d+$/);
  await expect(field).toHaveAttribute('aria-activedescendant', activeId!);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(/#\/status\?configuration=PaymentsDemo&adapter=Echo$/);
  await expect(page.getByText('PaymentsDemoReceiver')).toBeVisible();
});

test('task: open an adapter in a specific configuration via normal navigation', async ({
  page,
}) => {
  await currentApi(page, duplicates);
  await page.goto(path + '#/logging');
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: /^Adapter Status/ })
    .click();
  await chooseOption(page, 'Configuration', 'PaymentsDemo');
  await expect(page.getByRole('button', { name: 'Echo', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Echo', exact: true }).click();
  await expect(page).toHaveURL(/configuration=PaymentsDemo&adapter=Echo/);
  await expect(page.getByText('PaymentsDemoReceiver')).toBeVisible();
});

test('task: find configurations by the Dutch name via keyboard and via the sidebar', async ({
  page,
}) => {
  await currentApi(page);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  const trigger = page.getByRole('button', { name: /Search adapter/ });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Configuratiebeheer');
  const option = page.getByRole('option', { name: /Manage Configurations/ });
  await expect(option).toContainText('also known as “Configuratiebeheer”');
  await expect(option).toContainText('FrankTest · ACC');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(
    page.getByRole('combobox', { name: 'Search page, configuration or adapter' }),
  ).toBeFocused();
  await page.keyboard.type('Manage Configurations');
  await expect(
    page.getByRole('listbox', { name: 'Search results' }).getByRole('option').first(),
  ).toContainText('Manage Configurations');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Manage Configurations' })).toBeVisible();
  await expect(page).toHaveURL(/#\/configurations\/manage$/);
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: /^Adapter Status/ })
    .click();
  await page.getByRole('link', { name: 'Manage Configurations' }).click();
  await expect(page.getByRole('heading', { name: 'Manage Configurations' })).toBeVisible();
});

test('search leaves out pages the role may not open', async ({ page }) => {
  await currentApi(page, { denyLogging: true });
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(
    page.getByRole('combobox', { name: 'Search page, configuration or adapter' }),
  ).toBeFocused();
  await page.keyboard.type('Log Files');
  await expect(
    page.getByRole('listbox', { name: 'Search results' }).getByRole('option'),
  ).toHaveCount(0);
  await expect(page.getByText('No results for “Log Files”.')).toBeVisible();
});

test('palette: Recent group after visiting pages; observer sees no mutating actions', async ({
  page,
}) => {
  await currentApi(page, duplicates);
  await page.goto(path + '#/status?configuration=PaymentsDemo&adapter=Echo');
  await expect(page.getByText('PaymentsDemoReceiver')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Logging' })
    .click();
  await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const recent = page.getByRole('group', { name: 'Recent' }).getByRole('option');
  await expect(recent.nth(0)).toContainText('Logging');
  await expect(recent.nth(1)).toContainText('Echo');
  await expect(recent.nth(1)).toContainText('PaymentsDemo');
  const field = page.getByRole('combobox', { name: 'Search page, configuration or adapter' });
  await field.fill('>');
  const actions = page.getByRole('group', { name: 'Actions' }).getByRole('option');
  await expect(actions.first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Recent' })).toHaveCount(0);
  await expect(
    actions.filter({ hasText: /Stop adapter|Start adapter|Reload configuration/ }),
  ).toHaveCount(0);
  await field.fill('>stop echo');
  await expect(page.getByText('No results for “>stop echo”.')).toBeVisible();
  // Uitzetten en wissen in Console Settings.
  await field.fill('>settings');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Console Settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear recent items' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recent items cleared.' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByRole('listbox').getByRole('option').first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Recent' })).toHaveCount(0);
});
