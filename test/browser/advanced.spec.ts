import { expect, Page, Request, test } from '@playwright/test';

const path = '/iaf/gui/';
const OBSERVER = [
  'getAdapters',
  'getServiceListeners',
  'getIbisStoreSummary',
  'generateSQL',
  'browseQueue',
  'getMessageBrowsers',
  'getWebServices',
  'getSecurityItems',
];
const TESTER = [
  ...OBSERVER,
  'executeJdbcQuery',
  'browseJdbcTable',
  'putJmsMessage',
  'browseMessages',
  'browseMessage',
];

interface Options {
  links?: string[];
  factories?: string[];
  query?: (request: Request) => { status?: number; body: string };
}

async function mockApi(page: Page, options: Options = {}) {
  const sent: Request[] = [];
  const links = options.links ?? TESTER;
  await page.route(/\/iaf\/frankdoc\//, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>doc</title><h1>Frank!Doc</h1>',
    }),
  );
  await page.route('**/iaf/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = decodeURIComponent(url.pathname).replace(/^.*\/iaf\/api\/?/, '');
    if (p === 'server/info')
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'tester',
          applicationServer: 'Tomcat',
        },
      });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: {
          links: links.map((name) => ({
            name,
            type: name.startsWith('get') ? 'GET' : 'POST',
            href: 'http://x/iaf/api/' + name,
            roles: ['IbisTester'],
          })),
        },
      });
    if (p === 'securityitems')
      return route.fulfill({
        json: {
          securityRoles: [
            { name: 'IbisObserver', allowed: false },
            { name: 'IbisTester', allowed: true },
          ],
          expiringCertificates: [{ name: 'Keystore A', certificates: ['cn=demo'] }],
          resourceFactories: [
            { name: 'DataSources', resources: [{ name: 'jdbc/demo', info: 'H2 demo' }] },
          ],
          authEntries: [{ alias: 'alias1', username: 'svc', password: 'NIET-TONEN' }],
          supportedConnectionOptions: { protocols: ['TLSv1.3'], cyphers: ['TLS_AES'] },
          xmlComponents: { 'SAXParserFactory-class': 'xerces' },
        },
      });
    if (p === 'environmentvariables')
      return route.fulfill({
        json: {
          'Application Constants': {
            Global: {
              'jdbc.datasource.default': 'jdbc/demo',
              'customViews.names': 'Doc,Ext',
              'customViews.Doc.name': 'Frank!Doc',
              'customViews.Doc.url': 'iaf/frankdoc/',
              'customViews.Ext.name': 'Handleiding',
              'customViews.Ext.url': 'https://example.org/',
            },
          },
        },
      });
    if (p === 'jdbc')
      return route.fulfill({
        json: {
          datasources: ['jdbc/demo', 'jdbc/other'],
          queryTypes: ['AUTO', 'SELECT', 'OTHER'],
          resultTypes: ['csv', 'xml', 'json'],
        },
      });
    if (p === 'jms')
      return route.fulfill({
        json: { connectionFactories: options.factories ?? ['jms/qcf'] },
      });
    if (p === 'server/configurations')
      return route.fulfill({
        json: [
          { name: 'IAF_Util', jdbcMigrator: true },
          { name: 'Other', jdbcMigrator: false },
        ],
      });
    if (p === 'inlinestores/overview')
      return route.fulfill({
        json: {
          Error: {
            items: [
              {
                configurationName: 'MessagesDemo',
                adapterName: 'Invoice',
                receiverName: 'InvoiceQueue',
                messageCount: 4,
              },
            ],
            totalMessageCount: 4,
          },
          Done: { items: [], totalMessageCount: 0 },
        },
      });
    if (p === 'webservices')
      return route.fulfill({
        json: {
          services: [],
          apiListeners: [
            {
              uriPattern: '/advanced/ping',
              methods: ['GET'],
              adapter: 'AdvancedPing',
              receiver: 'Api',
            },
          ],
          wsdls: [
            { name: 'ManageDatabase', configuration: 'IAF_Util', adapter: 'ManageDatabase' },
            {
              error: 'No inputvalidator provided',
              configuration: 'TestingDemo',
              adapter: 'GreetingEcho',
            },
          ],
        },
      });
    if (request.method() === 'POST') {
      sent.push(request);
      if (p === 'jdbc/query') {
        const reply = options.query?.(request) ?? {
          body: JSON.stringify({ fielddefinition: [{ name: 'N' }], rowset: [{ N: '8' }] }),
        };
        return route.fulfill({
          status: reply.status ?? 200,
          contentType: 'application/json',
          body: reply.body,
        });
      }
      if (p === 'jdbc/browse')
        return route.fulfill({
          json: {
            query: 'SELECT * FROM IBISSTORE',
            fielddefinition: { MESSAGEKEY: 'BIGINT', TYPE: 'CHAR' },
            result: [{ MESSAGEKEY: '1', TYPE: 'E' }],
          },
        });
      if (p === 'jdbc/summary')
        return route.fulfill({
          json: {
            result: [
              {
                type: 'L',
                name: 'messagelog',
                slotcount: 1,
                msgcount: 2,
                slots: [
                  {
                    id: 'orders-fwd',
                    configuration: 'MessagesDemo',
                    adapter: 'Order',
                    pipe: 'Forward',
                    msgcount: 2,
                    dates: [{ id: '2026-12-10', count: 2 }],
                  },
                ],
              },
            ],
          },
        });
      if (p === 'jdbc/liquibase')
        return route.fulfill({ json: { result: 'CREATE TABLE demo (id INT);' } });
      if (p === 'jms/browse')
        return route.fulfill({
          json: {
            numberOfMessages: 1,
            messages: [{ id: 'ID:1', correlationId: 'c1', text: '<a/>' }],
          },
        });
      if (p === 'jms/message') return route.fulfill({ status: 200, json: {} });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return sent;
}

test.describe('advanced section', () => {
  test('hub groups tools by task, shows missing rights and custom views', async ({ page }) => {
    await mockApi(page, { links: OBSERVER });
    await page.goto(path + '#/advanced');
    await expect(page.getByRole('heading', { name: 'Geavanceerd', level: 1 })).toBeVisible();
    const database = page.getByRole('region', { name: 'Database' });
    await expect(database.getByRole('link')).toHaveText([
      'Query uitvoeren',
      'Tabellen bekijken',
      'Ibisstore-overzicht',
      'Liquibase',
    ]);
    await expect(database.getByRole('listitem').first()).toContainText(
      'Geen toegang voor jouw rol',
    );
    const diagnostics = page.getByRole('region', { name: 'Diagnostiek en versie' });
    await expect(diagnostics.getByRole('link', { name: 'Frank!Doc' })).toBeVisible();
    await expect(diagnostics.getByRole('link', { name: /Handleiding/ })).toHaveAttribute(
      'href',
      'https://example.org/',
    );
    // Hulpbronnen van de bestaande zijbalk (#13); Report a Bug zonder servergegevens in de URL.
    const help = page.getByRole('region', { name: 'Hulpbronnen' });
    await expect(help.getByRole('link')).toHaveCount(5);
    await expect(help.getByRole('link', { name: /Fout melden/ })).toHaveAttribute(
      'href',
      'https://github.com/frankframework/frankframework/issues/new?template=1-bug.yml',
    );
    await expect(
      page
        .getByRole('navigation', { name: 'Hoofdmenu' })
        .getByRole('link', { name: 'Geavanceerd' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('palette finds old console names under Geavanceerd and respects the role', async ({
    page,
  }) => {
    await mockApi(page, { links: OBSERVER });
    await page.goto(path + '#/status');
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox').fill('Ibisstore Summary');
    await expect(dialog.getByRole('option').first()).toContainText('Ibisstore-overzicht');
    await dialog.getByRole('combobox').fill('Execute JDBC Query');
    await expect(dialog.getByRole('option', { name: /Query uitvoeren/ })).toHaveCount(0);
    await dialog.getByRole('combobox').fill('Browse JMS Queue');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/jms\/browse-queue/);
    await expect(page.getByRole('heading', { name: 'JMS-queue bekijken', level: 1 })).toBeVisible();
  });

  test('a read query runs directly, a mutating query only after confirmation', async ({ page }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/jdbc/execute-query');
    await expect(page.getByLabel('Datasource')).toHaveValue('jdbc/demo');
    await page.getByLabel('Resultaatformaat').selectOption('json');
    await page.getByLabel('Query', { exact: true }).fill('select count(*) as N from IBISSTORE');
    await page.getByRole('button', { name: 'Uitvoeren', exact: true }).click();
    await expect(page.getByRole('cell', { name: '8' })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0].postDataJSON()).toMatchObject({
      datasource: 'jdbc/demo',
      queryType: 'AUTO',
      resultType: 'json',
    });
    expect(page.url()).not.toContain('IBISSTORE');

    await page.getByLabel('Query', { exact: true }).fill('delete from IBISSTORE');
    await page.getByRole('button', { name: 'Uitvoeren…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Query uitvoeren' });
    await expect(dialog).toContainText('FrankTest · ACC');
    await expect(dialog).toContainText('delete from IBISSTORE');
    await expect(dialog.getByRole('button', { name: 'Annuleren' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Annuleren' }).click();
    expect(sent).toHaveLength(1);
    await page.getByRole('button', { name: 'Uitvoeren…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Query uitvoeren' }).click();
    await expect.poll(() => sent.length).toBe(2);
  });

  test('shows the server reason when a query fails', async ({ page }) => {
    await mockApi(page, {
      query: () => ({ status: 400, body: JSON.stringify({ error: 'Table "NOPE" not found' }) }),
    });
    await page.goto(path + '#/jdbc/execute-query');
    await page.getByLabel('Query', { exact: true }).fill('select * from NOPE');
    await page.getByRole('button', { name: 'Uitvoeren', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Table "NOPE" not found');
  });

  test('observers cannot open the query screen directly', async ({ page }) => {
    await mockApi(page, { links: OBSERVER });
    await page.goto(path + '#/jdbc/execute-query');
    await expect(page.getByText('Geen toegang').first()).toBeVisible();
  });

  test('browse tables keeps a shareable URL and shows rows', async ({ page }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/jdbc/browse-tables?datasource=jdbc/other&table=IBISSTORE&maxRow=10');
    await expect(page.getByRole('heading', { name: '1 rijen' })).toBeVisible();
    expect(sent[0].postDataJSON()).toMatchObject({
      datasource: 'jdbc/other',
      table: 'IBISSTORE',
      minRow: 1,
      maxRow: 10,
    });
    await expect(page.getByRole('columnheader', { name: 'MESSAGEKEY' })).toBeVisible();
  });

  test('ibisstore summary loads from a direct link and links to the message store', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(path + '#/ibisstore-summary?datasource=jdbc/demo');
    await expect(page.getByRole('heading', { name: 'Samenvatting · jdbc/demo' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Berichten/ })).toHaveAttribute(
      'href',
      /#\/MessagesDemo\/adapters\/Order\/pipes\/Forward\/stores\/Done$/,
    );
  });

  test('liquibase lists migrator configurations and generates SQL', async ({ page }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/liquibase');
    await expect(page.getByLabel('Configuratie', { exact: true })).toHaveValue('IAF_Util');
    await expect(page.getByLabel('Configuratie', { exact: true }).locator('option')).toHaveText(['IAF_Util']);
    await page.getByRole('button', { name: 'SQL genereren' }).click();
    await expect(page.getByText('Kies een changelogbestand.')).toBeVisible();
    await page
      .getByLabel('Changelog', { exact: true })
      .setInputFiles({
        name: 'changelog.xml',
        mimeType: 'text/xml',
        buffer: Buffer.from('<databaseChangeLog/>'),
      });
    await page.getByRole('button', { name: 'SQL genereren' }).click();
    await expect(page.getByRole('region', { name: 'Gegenereerde SQL' })).toContainText('CREATE TABLE demo');
    expect(sent).toHaveLength(1);
  });

  test('JMS send asks for confirmation with the destination; browse does not', async ({ page }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/jms/browse-queue?destination=Q.IN');
    await page.getByRole('button', { name: 'Bekijken' }).click();
    await expect(page.getByRole('heading', { name: '1 berichten' })).toBeVisible();
    expect(sent[0].postDataJSON()).toMatchObject({
      connectionFactory: 'jms/qcf',
      destination: 'Q.IN',
      type: 'QUEUE',
    });
    await page.getByRole('main').getByRole('link', { name: 'Bericht versturen' }).click();
    await expect(page).toHaveURL(/#\/jms\/send-message\?.*destination=Q.IN/);
    await page.getByLabel('Tekst').fill('<order/>');
    await page.getByRole('button', { name: 'Versturen…' }).click();
    const dialog = page.getByRole('dialog', { name: 'JMS-bericht versturen' });
    await expect(dialog).toContainText('Q.IN');
    await expect(dialog).toContainText('FrankTest · ACC');
    await dialog.getByRole('button', { name: 'Versturen' }).click();
    await expect(page.getByRole('status').getByText('Bericht verstuurd naar Q.IN.')).toBeVisible();
    expect(sent).toHaveLength(2);
    expect(page.url()).not.toContain('order');
  });

  test('JMS without factories explains there is nothing to do', async ({ page }) => {
    await mockApi(page, { factories: ['no connection factories found'] });
    await page.goto(path + '#/jms/browse-queue');
    await expect(page.getByText('geen JMS connection factories')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bekijken' })).toBeDisabled();
  });

  test('inline stores, webservices and security items show server data without secrets', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(path + '#/inlinestores/overview');
    await expect(page.getByRole('link', { name: /4 berichten openen/ })).toHaveAttribute(
      'href',
      /#\/MessagesDemo\/adapters\/Invoice\/receivers\/InvoiceQueue\/stores\/Error$/,
    );
    await page.goto(path + '#/webservices');
    await expect(page.getByRole('link', { name: 'WSDL van ManageDatabase', exact: true })).toHaveAttribute(
      'href',
      /\/iaf\/api\/webservices\/IAF_Util\/ManageDatabase\.wsdl$/,
    );
    await expect(page.getByText('No inputvalidator provided')).toBeVisible();
    await page.goto(path + '#/security-items');
    await expect(page.getByText('Certificaten verlopen binnenkort')).toBeVisible();
    await expect(page.getByText('IbisTester · jouw rol')).toBeVisible();
    await expect(page.getByText('NIET-TONEN')).toHaveCount(0);
    await page.getByLabel('Filter op naam, methode, pad of rol').fill('putJms');
    await expect(page).toHaveURL(/filter=putJms/);
    await expect(
      page.getByRole('region', { name: 'Endpoints en rollen' }).getByRole('rowheader'),
    ).toHaveText(['putJmsMessage']);
  });

  test('custom view opens by name from a direct link, at phone width too', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto(path + '#/customView/Frank!Doc');
    await expect(page.getByRole('heading', { name: 'Frank!Doc', level: 1 })).toBeVisible();
    await expect(
      page.frameLocator('iframe').getByRole('heading', { name: 'Frank!Doc' }),
    ).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
    await page.goto(path + '#/customView/Onbekend');
    await expect(page.getByRole('heading', { name: 'Onbekende weergave' })).toBeVisible();
  });

  test('version info does not call an external release feed', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (request) => {
      if (!request.url().startsWith('http://127.0.0.1')) external.push(request.url());
    });
    await mockApi(page);
    await page.goto(path + '#/iaf-update');
    await expect(page.getByText('FF! 10.3.0')).toBeVisible();
    await expect(page.getByRole('link', { name: /Releases van Frank!Framework/ })).toBeVisible();
    expect(external.filter((url) => !/fonts\.(googleapis|gstatic)/.test(url))).toEqual([]);
  });
});
