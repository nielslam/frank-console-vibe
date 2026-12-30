import { expect, Page, test } from '@playwright/test';

// Volglijst: adapters vastpinnen, doorvoer-sparkline uit client-side metingen.
const path = '/iaf/gui/';

async function mockApi(page: Page) {
  const counter = { processed: 100 };
  await page.route('**/iaf/api/**', async (route) => {
    const url = new URL(route.request().url());
    const p = decodeURIComponent(url.pathname).replace(/^.*\/iaf\/api\//, '');
    if (p === 'server/info')
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'admin',
        },
      });
    if (p === 'securityitems')
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisAdmin', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: ['getAdapters'].map((name) => ({ name, roles: ['IbisAdmin'] })) },
      });
    if (p === 'server/configurations')
      return route.fulfill({ json: [{ name: 'Demo', state: 'STARTED' }] });
    if (p === 'adapters')
      return route.fulfill({
        json: Object.fromEntries(
          ['Orders', 'Billing'].map((name) => [
            'Demo/' + name,
            {
              configuration: 'Demo',
              name,
              state: 'started',
              configured: true,
              started: true,
              messagesProcessed: name === 'Orders' ? counter.processed : 7,
              messagesInError: 0,
              receivers: [],
            },
          ]),
        ),
      });
    return route.fulfill({ json: {} });
  });
  return counter;
}

test('pin from the table, watch the sparkline fill and unpin via the palette', async ({ page }) => {
  await page.clock.install();
  const counter = await mockApi(page);
  await page.goto(path + '#/status');
  const table = page.getByTestId('adapter-table');
  await expect(table.getByRole('button', { name: 'Orders', exact: true })).toBeVisible();
  await expect(page.getByTestId('watching')).toHaveCount(0);

  const pin = page.getByRole('button', { name: 'Pin Orders' }).first();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await pin.click();
  await expect(page.getByRole('button', { name: 'Unpin Orders' }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const watching = page.getByTestId('watching');
  await expect(watching.getByTestId('watch-row')).toHaveCount(1);
  await expect(watching).toContainText('Orders');
  await expect(watching).toContainText('sampled every 30 s');
  await expect(watching.getByTestId('sparkline-collecting')).toBeVisible();

  // Twee polls met oplopende tellers: dan zijn er twee punten en verschijnt de lijn.
  counter.processed = 130;
  await page.clock.runFor(30_000);
  counter.processed = 190;
  await page.clock.runFor(30_000);
  const spark = watching.getByTestId('sparkline');
  await expect(spark).toBeVisible();
  await expect(spark).toHaveAttribute(
    'aria-label',
    /Throughput last 30 min: \d+(\.\d)?–\d+(\.\d)? per minute, now \d+/,
  );
  await page.screenshot({
    path: process.env.WATCHLIST_SHOT ?? test.info().outputPath('watching.png'),
  });

  await page.keyboard.press('ControlOrMeta+k');
  await page
    .getByRole('combobox', { name: 'Search page, configuration or adapter' })
    .fill('Unpin adapter Orders');
  await expect(page.getByRole('option').first()).toContainText('Unpin adapter Orders');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('watching')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pin Orders' }).first()).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
