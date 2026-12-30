import { expect, Page, Request, test } from '@playwright/test';
import { setChecked } from './ff';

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

async function mockApi(
  page: Page,
  options: { links?: string[]; batchStatus?: number; rows?: typeof messages } = {},
) {
  const list = options.rows ?? messages;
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
    const rows = list.filter((m) => !filter || m.correlationId.includes(filter));
    const skip = Number(url.searchParams.get('skip') ?? 0);
    const max = Number(url.searchParams.get('max') ?? 20);
    return route.fulfill({
      json: {
        totalMessages: list.length,
        skipMessages: skip,
        messageCount: list.length,
        recordsFiltered: rows.length,
        messages: rows.slice(skip, skip + max),
        targetStates: { AVAILABLE: { name: 'Available' } },
      },
    });
  });
  return sent;
}

test('status to error store, one message and back with filters intact', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status?configuration=Demo&adapter=InvoiceProcessor');
  await page.getByRole('link', { name: 'Error store of InvoiceQueue, 3 messages' }).click();
  await expect(page.getByRole('heading', { name: 'Error store', level: 1 })).toBeVisible();
  await expect(page.getByText(/Error store: messages whose processing failed/)).toBeVisible();
  await page.getByText('Filters', { exact: true }).click();
  await page.getByRole('searchbox', { name: 'Correlation ID' }).fill('corr-b');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/correlationId=corr-b/);
  await expect(page.getByText('1–1 of 1 (filtered from 3)')).toBeVisible();
  await page.getByRole('link', { name: 'View message 2' }).click();
  await expect(page.getByRole('heading', { name: 'Message 2' })).toBeVisible();
  await expect(page.getByText('Invalid XML', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/messages\/2\?correlationId=corr-b/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Message 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to error store' }).click();
  await expect(page).toHaveURL(/stores\/Error\?correlationId=corr-b$/);
  await expect(page.getByRole('searchbox', { name: 'Correlation ID' })).toHaveValue('corr-b');
  await page.getByRole('link', { name: 'Back to adapter InvoiceProcessor' }).click();
  await expect(page).toHaveURL(/status\?configuration=Demo&adapter=InvoiceProcessor/);
});

test('a batch resend shows source, messages and consequences and reports partial failure', async ({
  page,
}) => {
  const sent = await mockApi(page, { batchStatus: 202 });
  await page.goto(path + '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error');
  await setChecked(page.getByRole('checkbox', { name: 'Select message 1' }), true);
  await setChecked(page.getByRole('checkbox', { name: 'Select message 2' }), true);
  await page.getByRole('button', { name: 'Resend' }).click();
  const dialog = page.getByRole('dialog', { name: 'Resend 2 messages' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('InvoiceQueue', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Demo', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/full processing/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(sent).toHaveLength(0);
  await page.getByRole('button', { name: 'Resend' }).click();
  await dialog.getByRole('button', { name: 'Resend' }).click();
  await expect(page.getByText(/1 of 2 messages resent/)).toBeVisible();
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
  await setChecked(page.getByRole('checkbox', { name: 'Select message 1' }), true);
  await setChecked(page.getByRole('checkbox', { name: 'Select message a/3' }), true);
  const action = page.getByRole('button', { name: /^To / });
  await action.click();
  const dialog = page.getByRole('dialog', { name: /^Move to / });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('InvoiceQueue', { exact: true })).toBeVisible();
  await expect(dialog.getByText(/from “Error” to “Available”/)).toBeVisible();
  await expect(dialog.getByText(/up again for processing/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(sent).toHaveLength(0);
  await action.click();
  await dialog.getByRole('button', { name: 'Move' }).click();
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
  await setChecked(page.getByRole('checkbox', { name: 'Select message 1' }), true);
  await setChecked(page.getByRole('checkbox', { name: 'Select message a/3' }), true);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as ZIP' }).click();
  expect((await download).suggestedFilename()).toBe('messages.zip');
  expect(sent).toHaveLength(1);
  expect(sent[0].method()).toBe('POST');
  expect(new URL(sent[0].url()).pathname).toBe(store + '/messages/download');
  expect(sent[0].postData()).toContain(btoa('1') + ',' + btoa('a/3'));
  await expect(page.getByText('2 messages downloaded as ZIP.')).toBeVisible();
});

test('single delete from the detail uses the Base64 id and returns to the list', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(
    path +
      '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error/messages/a%2F3?page=1',
  );
  await expect(page.getByRole('heading', { name: 'Message a/3' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete message' });
  await expect(dialog.getByText('a/3', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText('Message a/3 deleted.')).toBeVisible();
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
  await expect(page.getByText(/Showing the first 20,000 of 60,019\s+characters/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download full message' }).click();
  expect((await download).suggestedFilename()).toBe('msg-1.xml');
});

test('without browseMessages store links disappear and direct routes are denied', async ({
  page,
}) => {
  await mockApi(page, { links: READ });
  await page.goto(path + '#/status?configuration=Demo&adapter=InvoiceProcessor');
  await expect(page.getByText('Error store (3)')).toBeVisible();
  await expect(page.getByRole('link', { name: /Error store/ })).toHaveCount(0);
  await page.goto(path + '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
});

for (const missing of ['browseMessages', 'browseMessage', 'downloadMessage']) {
  test(`without ${missing} the routes follow the upstream permission chain`, async ({ page }) => {
    await mockApi(page, { links: [...READ, ...STORE.filter((link) => link !== missing)] });
    const list = '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error';
    await page.goto(path + list);
    const listDenied = missing !== 'downloadMessage';
    await expect(
      page.getByRole('heading', { name: listDenied ? 'No access' : 'Error store', level: 1 }),
    ).toBeVisible();
    await page.goto(path + list + '/messages/1');
    // Upstream: het bericht vraagt browseMessages + downloadMessage, niet browseMessage.
    if (missing === 'browseMessage')
      await expect(page.getByRole('heading', { name: 'No access' })).toHaveCount(0);
    else await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  });
}

test('the error store is found via Ctrl/Cmd+K', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page
    .getByRole('combobox', { name: 'Search page, configuration or adapter' })
    .fill('error store');
  await page.getByRole('option', { name: /Error store · InvoiceQueue/ }).click();
  await expect(page).toHaveURL(
    /#\/Demo\/adapters\/InvoiceProcessor\/receivers\/InvoiceQueue\/stores\/Error$/,
  );
  await expect(page.getByRole('heading', { name: 'Error store', level: 1 })).toBeVisible();
});

// ---- Fouten groeperen ----

const errorList = '#/Demo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error';
const refused = (id: string, host: string, at: number) => ({
  id,
  correlationId: 'corr-' + id,
  insertDate: at,
  comment: `Connection refused to ${host} (JdbcSender)`,
  position: Number(id),
});
const grouped = [
  refused('1', 'db01.example.com:5432', 1_796_932_342_000),
  refused('2', '10.0.0.7:1521', 1_796_932_341_000),
  { ...messages[0], id: '3', comment: 'Pipe [RejectInvoice] <invoice id="INV-A"/>', position: 3 },
  refused('4', 'localhost:5432', 1_796_932_340_000),
];

test('group by error: toggle, basis, expand a group and shareable URL', async ({ page }) => {
  await mockApi(page, { rows: grouped });
  await page.goto(path + errorList);
  // Advanced: standaard uit.
  await expect(page.getByRole('checkbox', { name: 'Select message 1' })).toBeVisible();
  const toggle = page.getByRole('switch', { name: 'Group by error' });
  await expect(toggle).not.toBeChecked();
  await setChecked(toggle, true);
  await expect(page).toHaveURL(/groupBy=error/);
  await expect(page.getByTestId('group-basis')).toContainText(
    '2 groups, based on 4 loaded messages (all 4 for these filters)',
  );
  await expect(page.getByText('Connection refused to <host>:<port> (JdbcSender)')).toBeVisible();
  await expect(page.getByText('3×')).toBeVisible();
  await page.getByRole('button', { name: /^Show 3 messages/ }).click();
  await expect(page).toHaveURL(/group=[0-9a-f]{8}/);
  expect(page.url()).not.toContain('refused');
  const detail = page.getByRole('region', { name: /3× Connection refused/ });
  await expect(detail.getByRole('link', { name: 'View message 4' })).toBeVisible();
  await expect(detail.getByRole('link', { name: 'View message 3' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('region', { name: /3× Connection refused/ })).toBeVisible();
  await setChecked(toggle, false);
  await expect(page).toHaveURL(/groupBy=none/);
  await expect(page.getByRole('checkbox', { name: 'Select message 1' })).toBeVisible();
});

test('bulk resend of a group names group, count and instance before POSTing', async ({ page }) => {
  const sent = await mockApi(page, { rows: grouped });
  await page.goto(path + errorList + '?groupBy=error');
  await page.getByRole('button', { name: /^Show 3 messages/ }).click();
  await page.getByRole('button', { name: 'Resend group' }).click();
  const dialog = page.getByRole('dialog', { name: 'Resend 3 messages in group' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('FrankTest', { exact: true })).toBeVisible();
  await expect(
    dialog.getByText('Connection refused to <host>:<port> (JdbcSender)', { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByText(/3 of 4 loaded messages/)).toBeVisible();
  await expect(dialog.getByText(/all 3 messages in this error group/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  expect(sent).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Resend' }).click();
  await expect(page.getByText('3 messages resent.', { exact: false })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(new URL(sent[0].url()).pathname).toBe(store);
  expect(sent[0].postData()).toContain('1,2,4');
});

test('without resend permission the group resend action is hidden', async ({ page }) => {
  await mockApi(page, {
    rows: grouped,
    links: [...READ, ...STORE.filter((link) => link !== 'resendReceiverMessages')],
  });
  await page.goto(path + errorList + '?groupBy=error');
  await page.getByRole('button', { name: /^Show 3 messages/ }).click();
  await expect(page.getByRole('button', { name: 'Delete group' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resend group' })).toHaveCount(0);
});

test.describe('simple view', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('groups by default and says the grouping is based on the loaded page', async ({ page }) => {
    const many = Array.from({ length: 25 }, (_, i) =>
      refused(String(i + 1), `10.0.0.${i}:5432`, 1_796_932_342_000 - i * 1000),
    );
    await mockApi(page, { rows: many });
    const lists: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/stores/Error?')) lists.push(request.url());
    });
    await page.goto(path + errorList);
    await expect(page.getByRole('switch', { name: 'Group by error' })).toBeChecked();
    await expect(page.getByTestId('group-basis')).toContainText(
      '1 group, based on 20 loaded messages of 25 for these filters',
    );
    await page.getByRole('button', { name: 'Load all (up to 1000)' }).click();
    await expect(page.getByTestId('group-basis')).toContainText(
      'based on 25 loaded messages (all 25 for these filters)',
    );
    expect(lists.some((url) => url.includes('max=100'))).toBe(true);
  });
});
