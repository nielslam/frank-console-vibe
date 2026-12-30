import { expect, Page, test } from '@playwright/test';
import { chooseOption } from './ff';

// Console Settings en de weergave Simple: deze spec start zonder opgeslagen instellingen.
test.use({ storageState: { cookies: [], origins: [] } });

const path = '/iaf/gui/';
const permissions = [
  'getAdapters',
  'getLogDirectory',
  'getFileContent',
  'executeJdbcQuery',
  'getLogConfiguration',
];

function api(page: Page) {
  return page.route('**/iaf/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/server/info'))
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'observer',
        },
      });
    if (url.pathname.endsWith('/server/configurations'))
      return route.fulfill({ json: [{ name: 'TX', state: 'STARTED' }] });
    if (url.pathname.endsWith('/adapters')) return route.fulfill({ json: {} });
    if (url.pathname.endsWith('/securityitems'))
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisObserver', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: permissions.map((name) => ({ name, roles: ['IbisObserver'] })) },
      });
    return route.abort('failed');
  });
}

test('Simple is the default and hides specialist menu items; Advanced shows them again', async ({
  page,
}) => {
  await api(page);
  await page.goto(path + '#/status');
  const menu = page.getByRole('navigation', { name: 'Main menu' });
  await expect(menu.getByRole('link', { name: 'Logging' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Execute Query' })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'Log Settings' })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-view', 'simple');

  // In het menu onder Management (niet meer dubbel onderaan het menupaneel).
  await menu.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(menu.getByRole('link', { name: 'Settings', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('a[aria-current="page"]')).toHaveCount(1);
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Console Settings' })).toBeVisible();
  const view = page.getByRole('group', { name: 'View' });
  await expect(view.getByRole('radio', { name: /^Simple/ })).toBeChecked();
  await view.getByRole('radio', { name: /^Advanced/ }).check();
  await expect(page.getByRole('status').filter({ hasText: 'View saved.' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-view', 'advanced');
  await expect(menu.getByRole('link', { name: 'Execute Query' })).toBeVisible();

  // Blijft bewaard na herladen; Reset zet de standaard terug.
  await page.reload();
  await expect(
    page.getByRole('group', { name: 'View' }).getByRole('radio', { name: /^Advanced/ }),
  ).toBeChecked();
  await page.getByRole('button', { name: 'Reset View to default' }).click();
  await expect(
    page.getByRole('group', { name: 'View' }).getByRole('radio', { name: /^Simple/ }),
  ).toBeChecked();
  await expect(menu.getByRole('link', { name: 'Execute Query' })).toHaveCount(0);

  // Hidden pages stay reachable by direct URL.
  await page.goto(path + '#/jdbc/execute-query');
  await expect(page.getByRole('heading', { level: 1, name: 'Execute Query' })).toBeVisible();
});

test('settings validate numbers, set the start page and can be found via search', async ({
  page,
}) => {
  await api(page);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { level: 1, name: 'Adapter Status' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page
    .getByRole('combobox', { name: 'Search page, configuration or adapter' })
    .fill('instellingen');
  await page.getByRole('option', { name: /Console Settings/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Console Settings' })).toBeVisible();

  const interval = page.getByRole('spinbutton', { name: 'Refresh interval' });
  await interval.fill('3');
  await interval.press('Tab');
  await expect(page.getByText('Use at least 10.')).toBeVisible();
  await expect(interval).toHaveAttribute('aria-invalid', 'true');
  await interval.fill('60');
  await interval.press('Tab');
  await expect(interval).not.toHaveAttribute('aria-invalid', 'true');

  await chooseOption(page, 'Start page', 'Logging');
  await page.goto(path);
  await expect(page).toHaveURL(/#\/logging$/);

  // Reset all via the Actions menu.
  await page.goto(path + '#/settings');
  await page.getByRole('button', { name: 'Actions for Console Settings' }).click();
  await page.getByRole('menuitem', { name: 'Reset all to defaults' }).click();
  await expect(page.getByText('All settings reset to defaults.')).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Refresh interval' })).toHaveValue('30');
});

test('settings page works at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await api(page);
  await page.goto(path + '#/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Console Settings' })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
});

