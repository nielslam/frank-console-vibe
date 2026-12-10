import { expect, Page, test } from '@playwright/test';

const path = '/iaf/gui/';
const links = ['getAdapters', 'getLogDirectory', 'getAllConfigurations'].map((name) => ({
  name,
  roles: ['IbisObserver'],
}));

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
            ? links.filter((link) => link.name !== 'getLogDirectory')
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
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
  await expect(page.getByText('FrankTest')).toBeVisible();
  await expect(page.getByText('ACC', { exact: true })).toBeVisible();
  await expect(page.getByText('Demo', { exact: true })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Ga naar inhoud' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.getByRole('link', { name: 'Logging' }).click();
  await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Logging' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
  await expect(page.getByText('Demo', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/configuration=TX&adapter=Demo/);
});

test('401 stores a local return route and login resumes that route', async ({ page }) => {
  const options: { status?: number } = { status: 401 };
  await currentApi(page, options);
  await page.goto(path + '#/status?configuration=TX');
  await expect(page.getByRole('heading', { name: 'Aanmelden bij Frank!Console' })).toBeVisible();
  await expect(page.getByText(/sessie is verlopen/)).toBeVisible();
  await expect(page).toHaveURL(/#\/login$/);
  options.status = undefined;
  await page.getByRole('button', { name: 'Aanmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
  await expect(page).toHaveURL(/#\/status\?configuration=TX$/);
  await expect(page.getByRole('combobox', { name: 'Configuratie' })).toHaveValue('TX');
});

test('hidden navigation and forbidden direct route follow role discovery', async ({ page }) => {
  await currentApi(page, { denyLogging: true });
  await page.goto(path + '#/logging/console/test.log');
  await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Logging' })).toHaveCount(0);
});

test('connection retry and explicit error / unknown routes', async ({ page }) => {
  const options: { status?: number } = { status: 502 };
  await currentApi(page, options);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Verbinding verbroken' })).toBeVisible();
  options.status = undefined;
  await page.getByRole('button', { name: 'Opnieuw proberen' }).click();
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
  await page.goto(path + '#/error');
  await expect(page.getByRole('heading', { name: 'Foutpagina' })).toBeVisible();
  await page.goto(path + '#/onbekend');
  await expect(page.getByRole('heading', { name: 'Pagina niet gevonden' })).toBeVisible();
});

test('a backend 403 is shown as access denied', async ({ page }) => {
  await currentApi(page, { status: 403 });
  await page.goto(path + '#/configurations');
  await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Aanmelden bij Frank!Console' })).toHaveCount(0);
});

test('known deep links keep their existing hash path', async ({ page }) => {
  await currentApi(page);
  await page.goto(path + '#/logging/console/test.log');
  await expect(page.getByRole('heading', { name: 'Logbestand' })).toBeVisible();
  await expect(page).toHaveURL(/#\/logging\/console\/test\.log$/);
});

test('browser Back restores the scroll position on the preceding view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 250 });
  await currentApi(page);
  await page.goto(path + '#/status?configuration=TX');
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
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
  await expect(page.getByText('132 adapters gevonden')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(50);
  await page.getByRole('button', { name: 'Meer tonen' }).click();
  await expect(page.getByRole('article')).toHaveCount(100);
  await page.getByLabel('Zoek adapter of receiver').fill('UniekeReceiver');
  await expect(page.getByRole('heading', { name: 'Adapter-103' })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Details en waarschuwingen' }).click();
  await expect(page.getByText('UniekeReceiver')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Adapters' }).getByText('Gestopt', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Receiver starten' })).toHaveCount(0);
  await page.getByLabel('Toestand', { exact: true }).selectOption('attention');
  await expect(page.getByRole('article')).toHaveCount(1);
  options.adaptersStatus = 502;
  await page.getByRole('button', { name: 'Vernieuwen', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('kunnen verouderd zijn');
  await expect(page.getByRole('heading', { name: 'Adapter-103' })).toBeVisible();
  await page.getByLabel('Configuratie', { exact: true }).selectOption('Leeg');
  await expect(page.getByText('Geen adapters gevonden voor deze selectie.')).toBeVisible();
});
