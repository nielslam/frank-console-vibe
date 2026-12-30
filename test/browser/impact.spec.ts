import { expect, Page, Request, test } from '@playwright/test';

const path = '/iaf/gui/';
const LINKS = [
  'getAdapters',
  'updateAdapter',
  'updateReceiver',
  'getAdapterStatistics',
  'getAllConfigurations',
  'updateConfiguration',
  'fullAction',
];

const receivers = (names: string[]) =>
  names.map((name) => ({ name, state: 'started', threadCount: 1, maxThreadCount: 2 }));
const adapters: Record<string, unknown> = {
  'Billing/InvoiceAdapter': {
    configuration: 'Billing',
    name: 'InvoiceAdapter',
    state: 'started',
    started: true,
    configured: true,
    errorStoreMessageCount: 4,
    receivers: receivers(['InvoiceQueue', 'InvoiceHttp', 'InvoiceFile']),
  },
};
for (let i = 1; i <= 12; i++)
  adapters[`Billing/Batch${String(i).padStart(2, '0')}`] = {
    configuration: 'Billing',
    name: `Batch${String(i).padStart(2, '0')}`,
    state: 'started',
    started: true,
    configured: true,
    receivers: [],
  };

async function mockApi(page: Page, stage = 'TST') {
  const sent: Request[] = [];
  await page.route('**/iaf/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = decodeURIComponent(url.pathname).replace(/^.*\/iaf\/api\//, '');
    if (p === 'server/info')
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': stage,
          userName: 'admin',
        },
      });
    if (p === 'securityitems')
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisAdmin', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: LINKS.map((name) => ({ name, roles: ['IbisAdmin'] })) },
      });
    if (request.method() !== 'GET') {
      sent.push(request);
      return route.fulfill({ status: 202, json: { status: 'ok' } });
    }
    if (p === 'server/configurations')
      return route.fulfill({
        json: [{ name: 'Billing', type: 'DirectoryClassLoader', state: 'STARTED' }],
      });
    if (p === 'adapters') return route.fulfill({ json: adapters });
    const one = /^configurations\/Billing\/adapters\/([^/]+)$/.exec(p);
    if (one) return route.fulfill({ json: adapters[`Billing/${one[1]}`] });
    const stats = /^configurations\/Billing\/adapters\/([^/]+)\/statistics$/.exec(p);
    if (stats)
      return route.fulfill({
        json: {
          pipeline: {
            processed: 100,
            inError: 0,
            inProcess: stats[1] === 'InvoiceAdapter' ? 12 : stats[1] === 'Batch03' ? 2 : 0,
          },
        },
      });
    return route.abort('failed');
  });
  return sent;
}

test('stop adapter shows its receivers and the messages in process', async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/status?configuration=Billing&adapter=InvoiceAdapter');
  await page.getByRole('button', { name: 'Stop adapter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Stop adapter?' });
  const impact = dialog.getByTestId('impact');
  await expect(impact).toContainText('Stops 3 receivers (InvoiceQueue, InvoiceHttp, InvoiceFile).');
  await expect(impact).toContainText(
    '12 messages currently in process will finish or be rolled back.',
  );
  await expect(impact).toContainText('Error store keeps 4 messages.');
  await expect(dialog.getByTestId('impact-stage')).toHaveCount(0);
  expect(sent).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Stop adapter' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].postDataJSON()).toEqual({ action: 'stop' });
});

test('reload configuration lists the adapters that restart', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/configurations/manage');
  await page.getByRole('button', { name: 'Actions for Billing' }).click();
  await page.getByRole('menuitem', { name: 'Reload' }).click();
  const impact = page.getByRole('dialog', { name: 'Reload configuration?' }).getByTestId('impact');
  await expect(impact).toContainText(
    'Restarts 13 adapters: Batch01, Batch02, Batch03, Batch04, Batch05, Batch06, Batch07, Batch08, Batch09, Batch10 and 3 more.',
  );
  await expect(impact).toContainText(
    '2 of them are currently processing messages (Batch03, InvoiceAdapter)',
  );
});

test('PRD: a stage banner and typing the adapter name before stopping', async ({ page }, info) => {
  const sent = await mockApi(page, 'PRD');
  await page.goto(path + '#/status?configuration=Billing&adapter=InvoiceAdapter');
  await page.getByRole('button', { name: 'Stop adapter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Stop adapter?' });
  await expect(dialog.getByTestId('impact-stage')).toContainText('Production (PRD)');
  await expect(dialog.getByTestId('impact')).toContainText('12 messages currently in process');
  const confirm = dialog.getByRole('button', { name: 'Stop adapter' });
  await expect(confirm).toBeDisabled();
  const field = dialog.getByRole('textbox', { name: /Type InvoiceAdapter to confirm/ });
  await field.fill('Invoice');
  await expect(confirm).toBeDisabled();
  await field.fill('InvoiceAdapter');
  await expect(confirm).toBeEnabled();
  const shots = process.env.FRANK_SCREENSHOTS;
  if (shots) await dialog.screenshot({ path: `${shots}/impact-prd-stop-adapter.png` });
  else await dialog.screenshot({ path: info.outputPath('impact-prd.png') });
  await confirm.click();
  await expect.poll(() => sent.length).toBe(1);
});
