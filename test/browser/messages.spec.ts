import { expect, Page, Request, test } from '@playwright/test';

const path = '/iaf/gui/';
const store =
  '/iaf/api/configurations/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error';
const READ = ['getAdapters', 'getLogDirectory', 'getAllConfigurations'];
const STORE = [
  'browseMessages',
  'browseMessage',
  'getFields',
  'downloadMessage',
  'downloadMessages',
  'resendReceiverMessage',
  'resendReceiverMessages',
  'deleteReceiverMessage',
  'deleteReceiverMessages',
  'changeMessagesProcessState',
];
const large = '<invoice>' + 'x'.repeat(60_000) + '</invoice>';
const messages = [
  {
    id: '1',
    correlationId: 'corr-a',
    insertDate: 1_796_932_342_000,
    comment: 'Pipe [Reject] A',
    position: 1,
  },
  {
    id: '2',
    correlationId: 'corr-b',
    insertDate: 1_796_932_341_000,
    comment: 'Pipe [Reject] B',
    position: 2,
  },
  {
    id: 'a/3',
    correlationId: 'corr-c',
    insertDate: 1_796_932_340_000,
    comment: 'Pipe [Reject] C',
    position: 3,
  },
];
const bodies: Record<string, string> = {
  '1': large,
  '2': '<invoice><open></invoice>',
  'a/3': 'tekst',
};

async function mockApi(page: Page, options: { links?: string[]; batchStatus?: number } = {}) {
  const sent: Request[] = [];
  const links = options.links ?? [...READ, ...STORE];
  await page.route('**/iaf/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = decodeURIComponent(url.pathname);
    if (url.pathname.endsWith('/server/info'))
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'admin',
        },
      });
    if (url.pathname.endsWith('/securityitems'))
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisAdmin', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: links.map((name) => ({ name, roles: ['IbisAdmin'] })) },
      });
    if (url.pathname.endsWith('/server/configurations'))
      return route.fulfill({ json: [{ name: 'Demo', state: 'STARTED' }] });
    if (url.pathname.endsWith('/adapters'))
      return route.fulfill({
        json: {
          'Demo/InvoiceProcessor': {
            configuration: 'Demo',
            name: 'InvoiceProcessor',
            state: 'started',
            configured: true,
            started: true,
            errorStoreMessageCount: 3,
            receivers: [
              {
                name: 'InvoiceQueue',
                state: 'started',
                transactionalStores: {
                  ERROR: { name: 'Error', numberOfMessages: 3 },
                  DONE: { name: 'Done', numberOfMessages: 0 },
                },
              },
            ],
            pipes: [{ name: 'Forward', hasMessageLog: true, messageLogCount: '5' }],
          },
        },
      });
    if (!url.pathname.includes('/stores/')) return route.abort('failed');
    if (request.method() !== 'GET') {
      sent.push(request);
      if (request.method() === 'POST' && url.pathname.endsWith('/stores/Error'))
        return route.fulfill({
          status: options.batchStatus ?? 200,
          json: options.batchStatus === 202 ? ['unable to retry message with id [2]'] : undefined,
        });
      return route.fulfill({ status: 200, body: '' });
    }
    if (p.endsWith('/fields'))
      return route.fulfill({
        json: {
          fields: [
            { property: 'id', displayName: 'Storage ID', fieldName: 'MESSAGEKEY', type: 'string' },
            {
              property: 'correlationId',
              displayName: 'Correlation ID',
              fieldName: 'CORRELATIONID',
              type: 'string',
            },
            {
              property: 'insertDate',
              displayName: 'Timestamp',
              fieldName: 'MESSAGEDATE',
              type: 'date',
            },
            { property: 'comment', displayName: 'Comment', fieldName: 'COMMENTS', type: 'string' },
          ],
        },
      });
    const detail = /\/messages\/([^/]+)$/.exec(url.pathname);
    if (detail) {
      const id = atob(decodeURIComponent(detail[1]));
      const message = messages.find((m) => m.id === id);
      return message
        ? route.fulfill({ json: { ...message, message: bodies[id] } })
        : route.fulfill({ status: 500, json: { error: 'not found' } });
    }
    const filter = url.searchParams.get('correlationId');
    const rows = messages.filter((m) => !filter || m.correlationId.includes(filter));
    return route.fulfill({
      json: {
        totalMessages: 3,
        skipMessages: 0,
        messageCount: 3,
        recordsFiltered: rows.length,
        messages: rows,
        targetStates: { AVAILABLE: { name: 'Available' } },
      },
    });
  });
  return sent;
}

test('status to error store, one message and back with filters intact', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status?configuration=Demo&adapter=InvoiceProcessor');
  await page.getByRole('link', { name: 'Foutopslag van InvoiceQueue, 3 berichten' }).click();
  await expect(page.getByRole('heading', { name: 'Foutopslag', level: 1 })).toBeVisible();
  await expect(
    page.getByText(/Foutopslag: berichten waarvan de verwerking is mislukt/),
  ).toBeVisible();
  await page.getByText('Filters', { exact: true }).click();
  await page.getByRole('searchbox', { name: 'Correlatie-ID' }).fill('corr-b');
  await page.getByRole('button', { name: 'Filters toepassen' }).click();
  await expect(page).toHaveURL(/correlationId=corr-b/);
  await expect(page.getByText('1–1 van 1 (gefilterd uit 3)')).toBeVisible();
  await page.getByRole('link', { name: 'Bericht 2 bekijken' }).click();
  await expect(page.getByRole('heading', { name: 'Bericht 2' })).toBeVisible();
  await expect(page.getByText('Ongeldige XML', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/messages\/2\?correlationId=corr-b/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Bericht 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Terug naar foutopslag' }).click();
  await expect(page).toHaveURL(/stores\/Error\?correlationId=corr-b$/);
  await expect(page.getByRole('searchbox', { name: 'Correlatie-ID' })).toHaveValue('corr-b');
  await page.getByRole('link', { name: 'Terug naar adapter InvoiceProcessor' }).click();
  await expect(page).toHaveURL(/status\?configuration=Demo&adapter=InvoiceProcessor/);
});

test('a batch resend shows source, messages and consequences and reports partial failure', async ({
  page,
}) => {
  const sent = await mockApi(page, { batchStatus: 202 });
  await page.goto(path + '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error');
  await page.getByRole('checkbox', { name: 'Bericht 1 selecteren' }).check();
  await page.getByRole('checkbox', { name: 'Bericht 2 selecteren' }).check();
  await page.getByRole('button', { name: 'Opnieuw verwerken' }).click();
  const dialog = page.getByRole('dialog', { name: '2 berichten opnieuw verwerken' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('InvoiceQueue', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Demo', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/volledige verwerking/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Annuleren' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(sent).toHaveLength(0);
  await page.getByRole('button', { name: 'Opnieuw verwerken' }).click();
  await dialog.getByRole('button', { name: 'Opnieuw verwerken' }).click();
  await expect(page.getByText(/1 van 2 berichten opnieuw aangeboden/)).toBeVisible();
  await expect(page.getByText('unable to retry message with id [2]')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(new URL(sent[0].url()).pathname).toBe(store);
  expect(sent[0].postData()).toContain('1,2');
});

test('a batch move shows source, target state and consequence before POSTing to move', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error');
  await page.getByRole('checkbox', { name: 'Bericht 1 selecteren' }).check();
  await page.getByRole('checkbox', { name: 'Bericht a/3 selecteren' }).check();
  const action = page.getByRole('button', { name: /^Naar / });
  await action.click();
  const dialog = page.getByRole('dialog', { name: /^Verplaatsen naar / });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('InvoiceQueue', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/van “Error” naar “Available”/)).toBeVisible();
  await expect(dialog.getByText(/opnieuw op voor verwerking/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Annuleren' }).click();
  await expect(dialog).toBeHidden();
  expect(sent).toHaveLength(0);
  await action.click();
  await dialog.getByRole('button', { name: 'Verplaatsen' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].method()).toBe('POST');
  expect(new URL(sent[0].url()).pathname).toBe(store + '/move/Available');
  expect(sent[0].postData()).toContain('1,a/3');
});

test('a ZIP download of the selection posts Base64 ids and saves messages.zip', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error');
  await page.getByRole('checkbox', { name: 'Bericht 1 selecteren' }).check();
  await page.getByRole('checkbox', { name: 'Bericht a/3 selecteren' }).check();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download als ZIP' }).click();
  expect((await download).suggestedFilename()).toBe('messages.zip');
  expect(sent).toHaveLength(1);
  expect(sent[0].method()).toBe('POST');
  expect(new URL(sent[0].url()).pathname).toBe(store + '/messages/download');
  expect(sent[0].postData()).toContain(btoa('1') + ',' + btoa('a/3'));
  await expect(page.getByText('2 berichten als ZIP gedownload.')).toBeVisible();
});

test('single delete from the detail uses the Base64 id and returns to the list', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(
    path +
      '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error/messages/a%2F3?page=1',
  );
  await expect(page.getByRole('heading', { name: 'Bericht a/3' })).toBeVisible();
  await page.getByRole('button', { name: 'Verwijderen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bericht verwijderen' });
  await expect(dialog.getByText('a/3', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Definitief verwijderen' }).click();
  await expect(page.getByText('Bericht a/3 verwijderd.')).toBeVisible();
  expect(sent[0].method()).toBe('DELETE');
  expect(new URL(sent[0].url()).pathname).toBe(
    store + '/messages/' + encodeURIComponent(btoa('a/3')),
  );
});

test('a large payload is bounded and can still be downloaded', async ({ page }) => {
  await mockApi(page);
  await page.route('**/messages/MQ==/download', (route) =>
    route.fulfill({
      body: large,
      headers: { 'content-disposition': 'attachment; filename="msg-1.xml"' },
    }),
  );
  await page.goto(
    path + '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error/messages/1',
  );
  await expect(page.getByText(/Eerste 20\.000 van 60\.019 tekens getoond/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Volledig bericht downloaden' }).click();
  expect((await download).suggestedFilename()).toBe('msg-1.xml');
});

test('without browseMessages store links disappear and direct routes are denied', async ({
  page,
}) => {
  await mockApi(page, { links: READ });
  await page.goto(path + '#/status?configuration=Demo&adapter=InvoiceProcessor');
  await expect(page.getByText('Foutopslag (3)')).toBeVisible();
  await expect(page.getByRole('link', { name: /Foutopslag/ })).toHaveCount(0);
  await page.goto(path + '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error');
  await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
});

for (const missing of ['browseMessages', 'browseMessage', 'downloadMessage']) {
  test(`without ${missing} the routes follow the upstream permission chain`, async ({ page }) => {
    await mockApi(page, { links: [...READ, ...STORE.filter((link) => link !== missing)] });
    const list = '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error';
    await page.goto(path + list);
    const listDenied = missing !== 'downloadMessage';
    await expect(
      page.getByRole('heading', { name: listDenied ? 'Geen toegang' : 'Foutopslag', level: 1 }),
    ).toBeVisible();
    await page.goto(path + list + '/messages/1');
    // Upstream: het bericht vraagt browseMessages + downloadMessage, niet browseMessage.
    if (missing === 'browseMessage')
      await expect(page.getByRole('heading', { name: 'Geen toegang' })).toHaveCount(0);
    else await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
  });
}

test('the error store is found via Ctrl/Cmd+K', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page
    .getByRole('combobox', { name: 'Zoek pagina, configuratie of adapter' })
    .fill('error store');
  await page.getByRole('option', { name: /Foutopslag · InvoiceQueue/ }).click();
  await expect(page).toHaveURL(
    /#\/Demo\/adapters\/InvoiceProcessor\/receivers\/InvoiceQueue\/stores\/Error$/,
  );
  await expect(page.getByRole('heading', { name: 'Foutopslag', level: 1 })).toBeVisible();
});
