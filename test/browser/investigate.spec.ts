import { expect, Page, test } from '@playwright/test';

// "Van fout naar context in één klik": van een foutbericht naar logs, Ladybug en opnieuw testen.
const path = '/iaf/gui/';
const detail = '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error/messages/1';
const ALL = [
  'getAdapters',
  'getLogDirectory',
  'getFileContent',
  'getAllConfigurations',
  'getAdapterStatistics',
  'getServiceListeners',
  'testPipeLine',
  'browseMessages',
  'browseMessage',
  'downloadMessage',
];
const at = 1_796_932_342_000;
const payload = '<invoice id="42">Secret amount</invoice>';

/** Logregel in de lokale tijd van de browser, zoals Frank hem schrijft. */
function line(offsetSeconds: number, text: string): string {
  const d = new Date(at + offsetSeconds * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())},000 ${text}`;
}

const log = [
  line(-300, 'INFO  [main] long before'),
  line(-10, 'ERROR [worker] InvoiceProcessor failed corr-a'),
  '\tat org.frankframework.Pipe.run(Pipe.java:12)',
  line(20, 'INFO  [worker] retry scheduled'),
  line(100, 'INFO  [main] a bit later'),
].join('\n');

async function mockApi(page: Page, links = ALL) {
  await page.route(/\/iaf\/(ladybug|testtool)(\/|\?|$)/, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><h1>ladybug</h1>' }),
  );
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
        },
      });
    if (p === 'securityitems')
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisAdmin', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: links.map((name) => ({ name, roles: ['IbisAdmin'] })) },
      });
    if (p === 'server/configurations')
      return route.fulfill({ json: [{ name: 'Demo', state: 'STARTED' }] });
    if (p === 'environmentvariables')
      return route.fulfill({
        json: { 'Application Constants': { Global: { 'testtool.enabled': 'true' } } },
      });
    if (p === 'adapters')
      return route.fulfill({
        json: {
          'Demo/InvoiceProcessor': {
            configuration: 'Demo',
            name: 'InvoiceProcessor',
            state: 'started',
            configured: true,
            started: true,
            errorStoreMessageCount: 1,
            messages: [{ level: 'ERROR', message: 'failed', date: at }],
            receivers: [
              {
                name: 'InvoiceQueue',
                state: 'started',
                transactionalStores: { ERROR: { name: 'Error', numberOfMessages: 1 } },
              },
            ],
          },
        },
      });
    if (p === 'logging')
      return route.fulfill({
        json: {
          count: 3,
          directory: '/opt/frank/logs',
          wildcard: '*',
          list: [
            {
              name: 'frank-stats.log',
              path: '/opt/frank/logs/frank-stats.log',
              type: 'file',
              lastModified: at + 9000,
            },
            {
              name: 'frank.log',
              path: '/opt/frank/logs/frank.log',
              type: 'file',
              lastModified: at + 120_000,
            },
            {
              name: 'frank.log.1',
              path: '/opt/frank/logs/frank.log.1',
              type: 'file',
              lastModified: at - 86_400_000,
            },
          ],
        },
      });
    if (p === 'file-viewer') return route.fulfill({ contentType: 'text/plain', body: log });
    if (/\/messages\/[^/]+$/.test(p))
      return route.fulfill({
        json: { id: '1', correlationId: 'corr-a', insertDate: at, message: payload },
      });
    return route.fulfill({ status: 404, json: { error: 'not mocked' } });
  });
}

test('from a failed message to the log lines around that moment, then widen', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + detail);
  const investigate = page.getByRole('region', { name: 'Investigate' });
  const logs = investigate.getByRole('link', { name: /Logs around this moment/ });
  await expect(logs).toContainText('frank.log, ±30 s');
  await logs.click();
  await expect(page).toHaveURL(new RegExp(`frank.log\\?around=${at}&window=30`));
  await expect(page.getByTestId('log-window')).toContainText('±30 s around');
  const lines = page.locator('.log-line__text');
  await expect(lines).toHaveText([
    /InvoiceProcessor failed corr-a/,
    /Pipe\.java/,
    /retry scheduled/,
  ]);
  await page.getByRole('button', { name: 'Widen to ±2 min' }).click();
  await expect(page).toHaveURL(/window=120/);
  await expect(lines).toHaveCount(4);
  await page.getByRole('button', { name: 'Show all lines' }).click();
  await expect(lines).toHaveCount(5);
  expect(page.url()).not.toContain('Secret');
});

test('test with this message preloads the payload via router state, never the URL', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + detail);
  await page.getByRole('button', { name: /Test with this message/ }).click();
  await expect(page).toHaveURL(/test-pipeline\?configuration=Demo&adapter=InvoiceProcessor/);
  expect(page.url()).not.toContain('invoice');
  await expect(page.getByTestId('preloaded-notice')).toBeVisible();
  await expect(page.locator('textarea').first()).toHaveValue(payload);
});

test('Ladybug copies the correlation id and says so on the Ladybug page', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockApi(page);
  await page.goto(path + detail);
  await page.getByRole('button', { name: /Ladybug report/ }).click();
  await expect(page).toHaveURL(/testing\/ladybug/);
  expect(page.url()).not.toContain('corr-a');
  await expect(page.getByTestId('investigate-notice')).toContainText('corr-a');
});

test('links the role may not use are hidden', async ({ page }) => {
  await mockApi(
    page,
    ALL.filter(
      (name) => !['testPipeLine', 'getServiceListeners', 'getLogDirectory'].includes(name),
    ),
  );
  await page.goto(path + detail);
  const investigate = page.getByRole('region', { name: 'Investigate' });
  await expect(investigate.getByRole('link', { name: /Statistics/ })).toBeVisible();
  await expect(investigate.getByText(/Logs/)).toHaveCount(0);
  await expect(investigate.getByText(/Ladybug/)).toHaveCount(0);
  await expect(investigate.getByText(/Test/)).toHaveCount(0);
});

test('needs attention offers Investigate with logs around the last error', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  await page.getByText('Investigate', { exact: true }).first().click();
  await page.getByRole('link', { name: /Logs around this moment/ }).click();
  await expect(page).toHaveURL(new RegExp(`logging\\?around=${at}&window=30`));
  await page.getByRole('link', { name: 'Open frank.log' }).click();
  await expect(page.getByTestId('log-window')).toBeVisible();
  await expect(page.locator('.log-line__text')).toHaveCount(3);
});
