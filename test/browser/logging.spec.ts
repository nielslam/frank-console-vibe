import { expect, Page, Request, test } from '@playwright/test';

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
        return route.fulfill({ status, json: { error: 'tijdelijk niet bereikbaar' } });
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
              destination: 'jdbc:h2:mem:issue4',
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
    .getByRole('navigation', { name: 'Hoofdmenu' })
    .getByRole('link', { name: 'Logging' })
    .click();
  await expect(page.getByRole('heading', { name: 'Logging', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Map' })).toContainText('tomcat');
  const searchbox = page.getByRole('searchbox', { name: 'Zoek bestand of map' });
  await searchbox.fill('parity');
  await expect(page).toHaveURL(/#\/logging\?q=parity$/);
  await expect(page.getByText('1 van 4 items')).toBeVisible();
  await page.getByLabel('Sorteren').selectOption('-lastModified');
  await expect(page).toHaveURL(/sort=-lastModified/);
  await expect(page.getByRole('link', { name: 'Download parity-demo.log' })).toHaveAttribute(
    'href',
    /file-viewer\?file=%2Fusr%2Flocal%2Ftomcat%2Flogs%2Fparity-demo\.log&accept=application%2Foctet-stream/,
  );
  await page.getByRole('link', { name: 'parity-demo.log', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'parity-demo.log' })).toBeVisible();
  await expect(page).toHaveURL(/#\/logging\/%2Fusr%2Flocal%2Ftomcat%2Flogs\/parity-demo\.log$/);
  await expect(page.getByText('6 van 6 regels')).toBeVisible();

  await page.getByLabel('Niveau').selectOption('ERROR');
  await expect(page).toHaveURL(/level=ERROR/);
  // De stacktrace erft het niveau van de foutregel.
  await expect(page.getByText('2 van 2 gevonden regels (6 in totaal)')).toBeVisible();
  const mentions = page.getByRole('navigation', { name: 'Genoemd in deze regels' });
  await expect(mentions.getByRole('link')).toHaveCount(1);
  await page.getByRole('button', { name: 'Regel 4 markeren' }).click();
  await expect(page).toHaveURL(/line=4/);

  // Gedeelde URL opent dezelfde weergave.
  await page.reload();
  await expect(page.getByLabel('Niveau')).toHaveValue('ERROR');
  await expect(page.locator('#log-line-4')).toHaveClass(/log-line--selected/);

  await mentions.getByRole('link', { name: /OrderProcessor/ }).click();
  await expect(page).toHaveURL(/#\/status\?configuration=MessagesDemo&adapter=OrderProcessor$/);
  await page.goBack();
  await page.getByRole('link', { name: 'Terug naar map' }).click();
  await expect(page).toHaveURL(/#\/logging\/%2Fusr%2Flocal%2Ftomcat%2Flogs#parity-demo\.log$/);
  await expect(page.getByRole('link', { name: 'parity-demo.log', exact: true })).toBeFocused();
});

test('task: open Log Settings via Ctrl/Cmd+K and via the Logging page', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/status');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Log Settings');
  const option = page.getByRole('listbox', { name: 'Zoekresultaten' }).getByRole('option').first();
  await expect(option).toContainText('Loginstellingen');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Loginstellingen' })).toBeVisible();
  await expect(page).toHaveURL(/#\/logging\/settings$/);
  await page.getByRole('link', { name: 'Terug naar logbestanden' }).click();
  await page.getByRole('link', { name: 'Loginstellingen' }).click();
  await expect(page.getByRole('heading', { name: 'Loginstellingen' })).toBeVisible();
  await page.goto(path + '#/logging');
  await page
    .getByRole('navigation', { name: 'Runtime-informatie' })
    .getByRole('link', { name: 'Verbindingen' })
    .click();
  await expect(page.getByRole('heading', { name: 'Verbindingen' })).toBeVisible();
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
  await expect(page.getByText('Lijst afgebroken')).toBeVisible();
  await expect(page.getByText('Deze map bevat 30 items; Frank toont er 3')).toBeVisible();
  const request = page.waitForRequest((r) => r.url().includes('wildcard='));
  await page.getByRole('button', { name: 'Zoek “29” op de server' }).click();
  expect(new URL((await request).url()).searchParams.get('wildcard')).toBe('*29*');
  await expect(page).toHaveURL(/wildcard=\*29\*/);
  await expect(
    page.getByRole('link', { name: 'parity-rotated-29.log', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Patroon wissen' }).click();
  await expect(page).not.toHaveURL(/wildcard/);
});

test('a failed refresh keeps the previous list and marks it as stale', async ({ page }) => {
  let status = 200;
  await mockApi(page, { directoryStatus: () => status });
  await page.goto(path + '#/logging');
  await expect(page.getByRole('link', { name: 'frank.log', exact: true })).toBeVisible();
  status = 503;
  await page.getByRole('button', { name: 'Vernieuwen' }).click();
  await expect(page.getByRole('alert')).toContainText('Je ziet de lijst van');
  await expect(page.getByText('Mogelijk verouderd')).toBeVisible();
  await expect(page.getByRole('link', { name: 'frank.log', exact: true })).toBeVisible();
});

test('a very large file stops at the limit, says so, and can still be loaded fully', async ({
  page,
}) => {
  const line = '2026-12-10 08:00:00,000 INFO  synthetic filler line for the size limit test\n';
  const big = line.repeat(Math.ceil((11 * 1024 * 1024) / line.length));
  await mockApi(page, { file: big });
  await page.goto(path + `#/logging/${encodeURIComponent(DIR)}/huge.log`);
  await expect(page.getByText('Laden afgebroken bij 10 MiB')).toBeVisible();
  await expect(page.getByText(/van \d[\d.]* regels/)).toBeVisible();
  // Rendering blijft begrensd tot de gekozen staart.
  await expect(page.locator('.log-line')).toHaveCount(1000);
  await page.getByRole('button', { name: 'Toch volledig laden' }).click();
  await expect(page.getByText('Laden afgebroken bij 10 MiB')).toBeHidden();
  await expect(page.getByText(/1000 van \d+ regels/)).toBeVisible();
  await page.getByRole('button', { name: 'Toon laatste 5000' }).click();
  await expect(page).toHaveURL(/tail=5000/);
});

test('log settings: changes are confirmed with target and consequence before sending', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/logging/settings');
  await page.getByLabel('Root-logniveau').selectOption('DEBUG');
  await page.getByLabel('Maximale lengte logbericht').fill('500');
  await page.getByRole('button', { name: 'Opslaan (2)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Loginstellingen wijzigen' });
  await expect(dialog).toContainText('INFO → DEBUG');
  await expect(dialog).toContainText('onbeperkt (-1) → 500 tekens');
  await expect(dialog).toContainText('gevoelige gegevens');
  await expect(dialog.getByRole('button', { name: 'Annuleren' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Wijzigen' }).click();
  await expect(page.getByText('Loginstellingen bijgewerkt.')).toBeVisible();
  expect(sent[0].method()).toBe('PUT');
  expect(sent[0].postDataJSON()).toEqual({
    loglevel: 'DEBUG',
    logIntermediaryResults: true,
    enableDebugger: false,
    maxMessageLength: 500,
  });

  await page.getByLabel('Niveau van org.frankframework.jdbc').selectOption('DEBUG');
  const logger = page.getByRole('dialog', { name: 'Logniveau van logger wijzigen' });
  await expect(logger).toContainText('org.frankframework.jdbc');
  await expect(logger).toContainText('WARN → DEBUG');
  await logger.getByRole('button', { name: 'Annuleren' }).click();
  await expect(page.getByLabel('Niveau van org.frankframework.jdbc')).toHaveValue('WARN');
  expect(sent).toHaveLength(1);
  await page.getByLabel('Niveau van org.frankframework.http').selectOption('ERROR');
  await page
    .getByRole('dialog', { name: 'Logdefinitie wijzigen' })
    .getByRole('button', { name: 'Niveau wijzigen' })
    .click();
  await expect(page.getByText('Logger org.frankframework.http staat nu op ERROR.')).toBeVisible();
  expect(sent[1].postDataJSON()).toEqual({ logger: 'org.frankframework.http', level: 'ERROR' });

  await page.getByRole('button', { name: 'Herconfigureren' }).click();
  await page
    .getByRole('dialog', { name: 'Log4j2 herconfigureren' })
    .getByRole('button', { name: 'Herconfigureren' })
    .click();
  await expect(page.getByText('Logdefinities opnieuw geladen.')).toBeVisible();
  expect(sent[2].postDataJSON()).toEqual({ reconfigure: true });

  await page.getByRole('searchbox', { name: 'Zoek logger' }).fill('jdbc');
  await expect(page).toHaveURL(/q=jdbc/);
  await expect(page.getByText('1 loggers')).toBeVisible();
});

test('add logger: validates, confirms and posts multipart', async ({ page }) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/logging/settings');
  await page.getByRole('link', { name: 'Logger toevoegen' }).click();
  await expect(page.getByRole('heading', { name: 'Logger toevoegen' })).toBeVisible();
  await page.getByLabel('Loggernaam').fill('org..fout');
  await page.getByRole('button', { name: 'Toevoegen' }).click();
  await expect(page.getByText('Gebruik een pakket- of klassenaam')).toBeVisible();
  await page.getByLabel('Loggernaam').fill('org.parity.mock');
  await page.getByLabel('Niveau').selectOption('WARN');
  await page.getByRole('button', { name: 'Toevoegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Logger toevoegen' });
  await expect(dialog).toContainText('org.parity.mock');
  await dialog.getByRole('button', { name: 'Toevoegen' }).click();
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
  await expect(
    page.getByText('Alleen-lezen: je rol mag deze instellingen niet wijzigen.'),
  ).toBeVisible();
  await expect(page.getByLabel('Root-logniveau')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Opslaan' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: /Niveau van/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Herconfigureren' })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Logger toevoegen' })).toHaveCount(0);
  await page.goto(path + '#/logging/settings/add');
  await expect(page.getByText('Deze rol heeft geen toegang tot Logger toevoegen.')).toBeVisible();
  await page.goto(path + '#/connections');
  await expect(page.getByText('Deze rol heeft geen toegang tot Verbindingen.')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Connection Overview');
  await expect(page.getByText('Geen resultaten voor “Connection Overview”.')).toBeVisible();
});

test('environment variables: configuration tabs and search in the URL, values never searchable in the palette', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto(path + '#/environment-variables');
  await expect(page.getByRole('heading', { name: 'Omgevingsvariabelen', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'PaymentsDemo' }).click();
  await expect(page).toHaveURL(/configuration=PaymentsDemo/);
  await expect(page.getByRole('row', { name: /^parity\.secret\.password/ })).toContainText('*****');
  await page.getByRole('searchbox', { name: 'Zoek op naam of waarde' }).fill('java');
  await expect(page).toHaveURL(/q=java/);
  await expect(
    page.getByRole('heading', { name: /Systeemproperties · JVM · 1 van 1/ }),
  ).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('/root');
  await expect(page.getByText('Geen resultaten voor “/root”.')).toBeVisible();
});

test('connections: filters in the URL and adapters link back to status', async ({ page }) => {
  await mockApi(page);
  await page.goto(path + '#/connections?direction=Inbound');
  await expect(page.getByText('1 van 2 verbindingen')).toBeVisible();
  await page.getByLabel('Richting').selectOption('');
  await page.getByLabel('Domein').selectOption('JDBC');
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
