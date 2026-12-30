import { expect, Page, Request, test } from '@playwright/test';
import { chooseOption } from './ff';

const path = '/iaf/gui/';
const DIR = '/usr/local/tomcat/logs';
const READ = [
  'getAdapters',
  'getLogDirectory',
  'getFileContent',
  'getLogConfiguration',
  'getLogDefinitions',
  'getEnvironmentVariables',
  'getConnections',
];
const MUTATE = ['updateLogConfiguration', 'updateLogDefinition', 'createLogDefinition'];

const LOG = [
  '2026-12-10 08:00:00,001 INFO  configuration [PaymentsDemo] loaded',
  '2026-12-10 08:00:00,120 INFO  adapter [PaymentEcho] started',
  '2026-12-10 08:00:01,000 DEBUG synthetic debug detail',
  '2026-12-10 08:00:03,000 ERROR adapter [OrderProcessor] synthetic failure',
  'org.frankframework.core.PipeRunException: synthetic failure',
  '2026-12-10 08:00:04,000 INFO  adapter [InvoiceProcessor] processed',
].join('\n');

function listing(directory: string, names: string[], count = names.length) {
  return {
    count,
    directory,
    wildcard: '*',
    list: [
      { name: '..', path: directory.replace(/\/[^/]+$/, ''), type: 'directory', lastModified: 0 },
      { name: 'archive', path: directory + '/archive', type: 'directory', lastModified: 1 },
      ...names.map((name, index) => ({
        name,
        path: `${directory}/${name}`,
        type: 'file',
        lastModified: 1796900000000 + index * 1000,
        size: 1000 * (index + 1),
        sizeDisplay: `${index + 1} KiB`,
      })),
    ],
  };
}

async function mockApi(
  page: Page,
  options: {
    links?: string[];
    file?: string;
    truncated?: boolean;
    directoryStatus?: () => number;
  } = {},
) {
  const sent: Request[] = [];
  const links = options.links ?? [...READ, ...MUTATE];
  const settings = {
    errorLevels: ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR'],
    loglevel: 'INFO',
    logIntermediaryResults: true,
    enableDebugger: false,
    maxMessageLength: -1,
  };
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
    if (request.method() !== 'GET') {
      sent.push(request);
      return route.fulfill({ status: request.method() === 'PUT' ? 202 : 200, json: {} });
    }
    if (p === 'server/configurations') return route.fulfill({ json: [{ name: 'PaymentsDemo' }] });
    if (p === 'adapters')
      return route.fulfill({
        json: {
          'PaymentsDemo/PaymentEcho': { configuration: 'PaymentsDemo', name: 'PaymentEcho' },
          'MessagesDemo/OrderProcessor': { configuration: 'MessagesDemo', name: 'OrderProcessor' },
          'MessagesDemo/InvoiceProcessor': {
            configuration: 'MessagesDemo',
            name: 'InvoiceProcessor',
          },
        },
      });
    if (p === 'logging') {
      const status = options.directoryStatus?.() ?? 200;
      if (status !== 200)
        return route.fulfill({ status, json: { error: 'temporarily unavailable' } });
      const directory = url.searchParams.get('directory') || DIR;
      const wildcard = url.searchParams.get('wildcard');
      if (wildcard) return route.fulfill({ json: listing(directory, ['parity-rotated-29.log']) });
      if (options.truncated)
        return route.fulfill({ json: listing(directory, ['a.log', 'b.log'], 30) });
      return route.fulfill({
        json: listing(directory, ['frank.log', 'frank.log.1', 'parity-demo.log']),
      });
    }
    if (p === 'file-viewer')
      return route.fulfill({
        contentType: 'text/plain',
        headers: { 'last-modified': 'Thu, 10 Dec 2026 20:39:07 GMT' },
        body: options.file ?? LOG,
      });
    if (p === 'server/logging') return route.fulfill({ json: settings });
    if (p === 'server/logging/settings')
      return route.fulfill({
        json: {
          definitions: [
            { name: 'org.frankframework', level: 'INFO', appenders: ['file', 'stdout'] },
            { name: 'org.frankframework.http', level: 'WARN' },
          ],
          loggers: { 'org.frankframework.core': 'INFO', 'org.frankframework.jdbc': 'WARN' },
        },
      });
    if (p === 'environmentvariables')
      return route.fulfill({
        json: {
          'Application Constants': {
            Global: { 'instance.name': 'FrankTest', 'dtap.stage': 'ACC' },
            PaymentsDemo: { 'parity.secret.password': '*****', 'instance.name': 'FrankTest' },
          },
          'Environment Variables': { HOME: '/root', 'properties.hide': 'parity.secret.password' },
          'System Properties': { 'java.version': '21' },
        },
      });
    if (p === 'connections')
      return route.fulfill({
        json: {
          data: [
            {
              domain: 'JDBC',
              destination: 'jdbc:h2:mem:frankvibe',
              adapterName: 'PaymentEcho',
              componentName: 'Query-sender',
              direction: 'Outbound',
            },
            {
              domain: 'HTTP',
              destination: 'address [/services/x]',
              adapterName: 'OrderProcessor',
              componentName: 'Listener',
              direction: 'Inbound',
            },
          ],
        },
      });
    return route.abort('failed');
  });
  return sent;
}

test('task: find a log file, read it focused, and return to the adapter (keyboard + URL state)', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Logging' })
    .click();
  await expect(page.getByRole('heading', { name: 'Logging', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Directory' })).toContainText('tomcat');
  const searchbox = page.getByRole('searchbox', { name: 'Search file or directory' });
  await searchbox.fill('parity');
  await expect(page).toHaveURL(/#\/logging\?q=parity$/);
  await expect(page.getByText('1 of 4 items')).toBeVisible();
  await chooseOption(page, 'Sort', 'Newest first');
  await expect(page).toHaveURL(/sort=-lastModified/);
  await expect(page.getByRole('link', { name: 'Download parity-demo.log' })).toHaveAttribute(
    'href',
    /file-viewer\?file=%2Fusr%2Flocal%2Ftomcat%2Flogs%2Fparity-demo\.log&accept=application%2Foctet-stream/,
  );
  await page.getByRole('link', { name: 'parity-demo.log', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'parity-demo.log' })).toBeVisible();
  await expect(page).toHaveURL(/#\/logging\/%2Fusr%2Flocal%2Ftomcat%2Flogs\/parity-demo\.log$/);
  await expect(page.getByText('6 of 6 lines')).toBeVisible();

  await chooseOption(page, 'Level', 'ERROR only');
  await expect(page).toHaveURL(/level=ERROR/);
  // De stacktrace erft het niveau van de foutregel.
  await expect(page.getByText('2 of 2 matching lines (6 in total)')).toBeVisible();
  const mentions = page.getByRole('navigation', { name: 'Mentioned in these lines' });
  await expect(mentions.getByRole('link')).toHaveCount(1);
  await page.getByRole('button', { name: 'Mark line 4' }).click();
  await expect(page).toHaveURL(/line=4/);

  // Gedeelde URL opent dezelfde weergave.
  await page.reload();
  await expect(page.getByRole('combobox', { name: /Level$/ })).toContainText('ERROR only');
  await expect(page.locator('#log-line-4')).toHaveClass(/log-line--selected/);

  await mentions.getByRole('link', { name: /OrderProcessor/ }).click();
  await expect(page).toHaveURL(/#\/status\?configuration=MessagesDemo&adapter=OrderProcessor$/);
  await page.goBack();
  await page.getByRole('link', { name: 'Back to directory' }).click();
  await expect(page).toHaveURL(/#\/logging\/%2Fusr%2Flocal%2Ftomcat%2Flogs#parity-demo\.log$/);
  await expect(page.getByRole('link', { name: 'parity-demo.log', exact: true })).toBeFocused();
});

test('task: open Log Settings via Ctrl/Cmd+K and via the Logging page', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Log Settings');
  const option = page.getByRole('listbox', { name: 'Search results' }).getByRole('option').first();
  await expect(option).toContainText('Log Settings');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Log Settings' })).toBeVisible();
  await expect(page).toHaveURL(/#\/logging\/settings$/);
  await page.getByRole('link', { name: 'Back to log files' }).click();
  await page.getByRole('link', { name: 'Log Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Log Settings' })).toBeVisible();
  await page.goto(path + '#/logging');
  await page
    .getByRole('navigation', { name: 'Runtime information' })
    .getByRole('link', { name: 'Connection Overview' })
    .click();
  await expect(page.getByRole('heading', { name: 'Connection Overview' })).toBeVisible();
});

test('legacy ?directory=&file= links go to the path segments', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + `#/logging?directory=${encodeURIComponent(DIR)}&file=frank.log`);
  await expect(page).toHaveURL(/#\/logging\/%2Fusr%2Flocal%2Ftomcat%2Flogs\/frank\.log$/);
  await expect(page.getByRole('heading', { name: 'frank.log' })).toBeVisible();
});

test('a truncated directory is flagged and can be searched on the server', async ({ page }) => {
  await mockApi(page, { truncated: true });
  await page.goto(path + '#/logging?q=29');
  await expect(page.getByText('List truncated')).toBeVisible();
  await expect(page.getByText('This directory contains 30 items; Frank shows 3')).toBeVisible();
  const request = page.waitForRequest((r) => r.url().includes('wildcard='));
  await page.getByRole('button', { name: 'Search “29” on the server' }).click();
  expect(new URL((await request).url()).searchParams.get('wildcard')).toBe('*29*');
  await expect(page).toHaveURL(/wildcard=\*29\*/);
  await expect(
    page.getByRole('link', { name: 'parity-rotated-29.log', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear pattern' }).click();
  await expect(page).not.toHaveURL(/wildcard/);
});

test('a failed refresh keeps the previous list and marks it as stale', async ({ page }) => {
  let status = 200;
  await mockApi(page, { directoryStatus: () => status });
  await page.goto(path + '#/logging');
  await expect(page.getByRole('link', { name: 'frank.log', exact: true })).toBeVisible();
  status = 503;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toContainText('You are seeing the list from');
  await expect(page.getByText('Possibly outdated')).toBeVisible();
  await expect(page.getByRole('link', { name: 'frank.log', exact: true })).toBeVisible();
});

test('a very large file stops at the limit, says so, and can still be loaded fully', async ({
  page,
}) => {
  const line = '2026-12-10 08:00:00,000 INFO  synthetic filler line for the size limit test\n';
  const big = line.repeat(Math.ceil((11 * 1024 * 1024) / line.length));
  await mockApi(page, { file: big });
  await page.goto(path + `#/logging/${encodeURIComponent(DIR)}/huge.log`);
  await expect(page.getByText('Loading stopped at 10 MiB')).toBeVisible();
  await expect(page.getByText(/of \d[\d,]* lines/)).toBeVisible();
  // Rendering blijft begrensd tot de gekozen staart.
  await expect(page.locator('.log-line')).toHaveCount(1000);
  await page.getByRole('button', { name: 'Load fully anyway' }).click();
  await expect(page.getByText('Loading stopped at 10 MiB')).toBeHidden();
  await expect(page.getByText(/1000 of \d+ lines/)).toBeVisible();
  await page.getByRole('button', { name: 'Show last 5000' }).click();
  await expect(page).toHaveURL(/tail=5000/);
});

test('log settings: changes are confirmed with target and consequence before sending', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/logging/settings');
  await chooseOption(page, 'Root log level', 'DEBUG');
  await page.getByLabel('Maximum log message length').fill('500');
  await page.getByRole('button', { name: 'Save (2)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change log settings' });
  await expect(dialog).toContainText('INFO → DEBUG');
  await expect(dialog).toContainText('unlimited (-1) → 500 characters');
  await expect(dialog).toContainText('sensitive data');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByText('Log settings updated.')).toBeVisible();
  expect(sent[0].method()).toBe('PUT');
  expect(sent[0].postDataJSON()).toEqual({
    loglevel: 'DEBUG',
    logIntermediaryResults: true,
    enableDebugger: false,
    maxMessageLength: 500,
  });

  await chooseOption(page, 'Level of org.frankframework.jdbc', 'DEBUG');
  const logger = page.getByRole('dialog', { name: 'Change logger log level' });
  await expect(logger).toContainText('org.frankframework.jdbc');
  await expect(logger).toContainText('WARN → DEBUG');
  await logger.getByRole('button', { name: 'Cancel' }).click();
  await expect(
    page.getByRole('combobox', { name: 'Level of org.frankframework.jdbc' }),
  ).toContainText('WARN');
  expect(sent).toHaveLength(1);
  await chooseOption(page, 'Level of org.frankframework.http', 'ERROR');
  await page
    .getByRole('dialog', { name: 'Change log definition' })
    .getByRole('button', { name: 'Change level' })
    .click();
  await expect(page.getByText('Logger org.frankframework.http is now set to ERROR.')).toBeVisible();
  expect(sent[1].postDataJSON()).toEqual({ logger: 'org.frankframework.http', level: 'ERROR' });

  await page.getByRole('button', { name: 'Reconfigure' }).click();
  await page
    .getByRole('dialog', { name: 'Reconfigure Log4j2' })
    .getByRole('button', { name: 'Reconfigure' })
    .click();
  await expect(page.getByText('Log definitions reloaded.')).toBeVisible();
  expect(sent[2].postDataJSON()).toEqual({ reconfigure: true });

  await page.getByRole('searchbox', { name: 'Search logger' }).fill('jdbc');
  await expect(page).toHaveURL(/q=jdbc/);
  await expect(page.getByText('1 logger', { exact: true })).toBeVisible();
});

test('add logger: validates, confirms and posts multipart', async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/logging/settings');
  await page.getByRole('link', { name: 'Add Logger' }).click();
  await expect(page.getByRole('heading', { name: 'Add Logger' })).toBeVisible();
  await page.getByLabel('Logger name').fill('org..fout');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Use a package or class name')).toBeVisible();
  await page.getByLabel('Logger name').fill('org.parity.mock');
  await chooseOption(page, 'Level', 'WARN');
  await page.getByRole('button', { name: 'Add' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Logger' });
  await expect(dialog).toContainText('org.parity.mock');
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(page).toHaveURL(/#\/logging\/settings\?q=org\.parity\.mock$/);
  expect(sent[0].method()).toBe('POST');
  expect(sent[0].headers()['content-type']).toMatch(/multipart\/form-data/);
  expect(sent[0].postData()).toContain('org.parity.mock');
});

test('a read-only role sees settings but cannot change them, and runtime pages follow their rights', async ({
  page,
}) => {
  await mockApi(page, { links: READ.filter((name) => name !== 'getConnections') });
  await page.goto(path + '#/logging/settings');
  await expect(page.getByText('Read-only: your role may not change these settings.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: /Root log level$/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: /Level of/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reconfigure' })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Add Logger' })).toHaveCount(0);
  await page.goto(path + '#/logging/settings/add');
  await expect(page.getByText('This role has no access to Add Logger.')).toBeVisible();
  await page.goto(path + '#/connections');
  await expect(page.getByText('This role has no access to Connection Overview.')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Connection Overview');
  await expect(page.getByText('No results for “Connection Overview”.')).toBeVisible();
});

test('environment variables: configuration tabs and search in the URL, values never searchable in the palette', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + '#/environment-variables');
  await expect(
    page.getByRole('heading', { name: 'Environment Variables', level: 1 }),
  ).toBeVisible();
  await page.getByRole('tab', { name: 'PaymentsDemo' }).click();
  await expect(page).toHaveURL(/configuration=PaymentsDemo/);
  await expect(page.getByRole('row', { name: /^parity\.secret\.password/ })).toContainText('*****');
  await page.getByRole('searchbox', { name: 'Search by name or value' }).fill('java');
  await expect(page).toHaveURL(/q=java/);
  await expect(
    page.getByRole('heading', { name: /System Properties · JVM · 1 of 1/ }),
  ).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('/root');
  await expect(page.getByText('No results for “/root”.')).toBeVisible();
});

test('connections: filters in the URL and adapters link back to status', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/connections?direction=Inbound');
  await expect(page.getByText('1 of 2 connections')).toBeVisible();
  await chooseOption(page, 'Direction', 'All directions');
  await chooseOption(page, 'Domain', 'JDBC');
  await expect(page).toHaveURL(/domain=JDBC/);
  await page.getByRole('link', { name: 'PaymentEcho' }).click();
  await expect(page).toHaveURL(/#\/status\?configuration=PaymentsDemo&adapter=PaymentEcho$/);
});

test('logging stays usable at 390px without horizontal page scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mockApi(page);
  for (const route of [
    '#/logging',
    `#/logging/${encodeURIComponent(DIR)}/parity-demo.log`,
    '#/logging/settings',
    '#/environment-variables',
    '#/connections',
  ]) {
    await page.goto(path + route);
    await expect(page.locator('main h1')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, route).toBeLessThanOrEqual(0);
  }
});
