import { expect, Page, Request, test } from '@playwright/test';
import { configurationZip } from './zip';

const path = '/iaf/gui/';
const READ = [
  'getAdapters',
  'getLogDirectory',
  'getAllConfigurations',
  'getConfigurationXML',
  'getConfigurationByName',
  'getConfigurationDetailsByName',
  'downloadConfiguration',
  'downloadActiveConfigurations',
];
const MUTATE = [
  'uploadConfiguration',
  'updateConfiguration',
  'fullAction',
  'manageConfiguration',
  'deleteConfiguration',
];
const configurations = [
  {
    name: 'ParityDB',
    type: 'DatabaseClassLoader',
    state: 'STARTED',
    version: '1_a',
    filename: 'ParityDB-1.zip',
    created: '2026-12-01 10:00:00',
    user: 'admin',
  },
  { name: 'ParityDir', type: 'DirectoryClassLoader', state: 'STARTED' },
  { name: 'Broken', type: 'DirectoryClassLoader', state: 'STOPPED', exception: 'XML ongeldig' },
];
const versions = [
  {
    name: 'ParityDB',
    version: '1_a',
    loaded: true,
    active: true,
    autoreload: false,
    filename: 'ParityDB-1.zip',
    created: '2026-12-01 10:00:00',
    user: 'admin',
  },
  {
    name: 'ParityDB',
    version: '2_b',
    loaded: false,
    active: false,
    autoreload: false,
    filename: 'ParityDB-2.zip',
    created: '2026-12-02 10:00:00',
    user: 'admin',
  },
];

async function mockApi(
  page: Page,
  options: {
    links?: string[];
    uploadStatus?: number;
    uploadBody?: unknown;
    versions?: unknown[];
  } = {},
) {
  const sent: Request[] = [];
  const links = options.links ?? [...READ, ...MUTATE];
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
      if (request.method() === 'POST' && p === 'configurations')
        return route.fulfill({
          status: options.uploadStatus ?? 200,
          json: options.uploadBody ?? { 'ParityDB: 3_c': 'loaded' },
        });
      return route.fulfill({ status: 202, json: { status: 'ok' } });
    }
    if (p === 'server/configurations') return route.fulfill({ json: configurations });
    if (p === 'adapters') return route.fulfill({ json: {} });
    if (p === 'jdbc') return route.fulfill({ json: { datasources: ['jdbc/main', 'jdbc/other'] } });
    if (p === 'configurations/ParityDB/versions') return route.fulfill({ json: options.versions ?? versions });
    const download = /^configurations\/ParityDB\/versions\/(.+)\/download$/.exec(p);
    if (download)
      return route.fulfill({
        contentType: 'application/octet-stream',
        body: configurationZip('ParityDB', download[1], download[1] === '1_a' ? 'Echo' : 'EchoV2'),
      });
    if (p === 'configurations/ParityDir')
      return route.fulfill({
        contentType: 'application/xml',
        body: '<Configuration name="ParityDir">\n  <Adapter name="Alpha">\n    <EchoPipe/>\n  </Adapter>\n  <Adapter name="Beta">\n  </Adapter>\n</Configuration>',
      });
    if (p === 'configurations')
      return route.fulfill({ contentType: 'application/xml', body: '<Configurations/>' });
    return route.abort('failed');
  });
  return sent;
}

test('overview: find a configuration through the URL filter and reach every action from the menu', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/configurations/manage?q=parity');
  await expect(page.getByRole('heading', { name: 'Configuraties', level: 1 })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('searchbox', { name: 'Zoek configuratie' })).toHaveValue('parity');
  await page.getByRole('searchbox', { name: 'Zoek configuratie' }).fill('broken');
  await expect(page).toHaveURL(/q=broken/);
  await expect(page.getByText('XML ongeldig')).toBeVisible();
  await expect(page.getByText('Fout bij laden')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Zoek configuratie' }).fill('');

  // Actiemenu met toetsenbord: openen met pijl omlaag, sluiten met Escape.
  const menu = page.getByRole('button', { name: 'Acties voor ParityDir' });
  await menu.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'XML bekijken' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(page.getByRole('menu')).toBeHidden();

  // Herladen: eerst bevestiging met doel en gevolg; annuleren verstuurt niets.
  await menu.click();
  await page.getByRole('menuitem', { name: 'Herladen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Configuratie herladen?' });
  await expect(dialog).toContainText('ParityDir');
  await expect(dialog).toContainText('kort niet beschikbaar');
  await expect(dialog.getByRole('button', { name: 'Annuleren' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Annuleren' }).click();
  expect(sent).toHaveLength(0);
  await menu.click();
  await page.getByRole('menuitem', { name: 'Herladen' }).click();
  await dialog.getByRole('button', { name: 'Herladen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'geaccepteerd' })).toBeVisible();
  expect(sent.map((r) => [r.method(), new URL(r.url()).pathname, r.postDataJSON()])).toEqual([
    ['PUT', '/iaf/api/configurations/ParityDir', { action: 'reload' }],
  ]);

  // Volledig herladen staat in “Meer acties”.
  await page.getByRole('button', { name: 'Meer configuratieacties' }).click();
  await page.getByRole('menuitem', { name: 'Alle configuraties herladen' }).click();
  const full = page.getByRole('dialog', { name: 'Alle configuraties herladen?' });
  await expect(full).toContainText('Hele instantie');
  await full.getByRole('button', { name: 'Alles herladen' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].postDataJSON()).toEqual({ action: 'fullreload' });
});

test('versions: compare via a shareable URL, activate and delete only after confirmation', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/configurations/manage');
  await page.getByRole('link', { name: 'ParityDB' }).click();
  await expect(page.getByRole('heading', { name: 'Versies van ParityDB' })).toBeVisible();
  await expect(page).toHaveURL(/#\/configurations\/manage\/ParityDB$/);
  const rows = page.getByRole('row');
  await expect(rows.nth(1)).toContainText('2_b');
  await expect(rows.nth(2)).toContainText('Draait');
  await expect(rows.nth(2)).toContainText('Startversie');

  await page.getByRole('button', { name: 'Acties voor versie 2_b' }).click();
  await page.getByRole('menuitem', { name: 'Vergelijken met draaiende versie' }).click();
  await expect(page).toHaveURL(/compare=1_a,2_b/);
  await expect(page.getByText('2 bestanden gewijzigd')).toBeVisible();
  await expect(page.getByText('Toegevoegd:').first()).toBeAttached();
  await expect(
    page.locator('.diff__line--add').filter({ hasText: 'EchoV2' }).first(),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByText('2 bestanden gewijzigd')).toBeVisible();

  await page.getByRole('button', { name: 'Acties voor versie 2_b' }).click();
  await page.getByRole('menuitem', { name: 'Startversie maken' }).click();
  const activate = page.getByRole('dialog', { name: 'Startversie wijzigen?' });
  await expect(activate).toContainText('Versie 1_a verliest die markering');
  await activate.getByRole('button', { name: 'Startversie maken' }).click();
  await expect(page.getByRole('button', { name: 'Nu herladen' })).toBeVisible();

  await page.getByRole('button', { name: 'Acties voor versie 1_a' }).click();
  await page.getByRole('menuitem', { name: 'Versie verwijderen' }).click();
  const remove = page.getByRole('dialog', { name: 'Versie verwijderen?' });
  await expect(remove).toContainText('Deze versie draait nu');
  await remove.getByRole('button', { name: 'Verwijderen' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent.map((r) => [r.method(), decodeURIComponent(new URL(r.url()).pathname)])).toEqual([
    ['PUT', '/iaf/api/configurations/ParityDB/versions/2_b'],
    ['DELETE', '/iaf/api/configurations/ParityDB/versions/1_a'],
  ]);
  expect(sent[0].postDataJSON()).toEqual({ activate: true });
});

test('upload: wrong type, conflict and success give concrete feedback; nothing is sent before confirmation', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/configurations/manage');
  await page.getByRole('link', { name: 'Configuratie uploaden' }).click();
  await expect(
    page.getByRole('heading', { name: 'Configuratie uploaden', level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel('Datasource')).toHaveValue('jdbc/main');
  const file = page.getByLabel('kies een bestand');

  await file.setInputFiles({
    name: 'gateway.yaml',
    mimeType: 'text/yaml',
    buffer: Buffer.from('a: 1'),
  });
  await expect(page.getByRole('alert')).toContainText(
    'Dit bestandstype wordt niet ondersteund (.yaml)',
  );
  await file.setInputFiles({
    name: 'kapot.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('geen zip'),
  });
  await expect(page.getByRole('alert')).toContainText('geen geldig zip-archief');

  // Bestaande versie zonder startvlag: Frank zou weigeren, dus blokkeren we vooraf.
  await page.getByRole('checkbox', { name: /^Startversie/ }).uncheck();
  await file.setInputFiles({
    name: 'ParityDB-2.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('ParityDB', '2_b'),
  });
  await expect(page.getByText('Versie bestaat al')).toBeVisible();
  await page.getByRole('button', { name: 'Controleren en uploaden' }).click();
  await expect(page.getByRole('alert')).toContainText('Versie 2_b van ParityDB bestaat al');
  await expect(page.getByRole('dialog')).toBeHidden();

  // Met startvlag vervangt Frank de versie: dat staat expliciet in de bevestiging.
  await page.getByRole('checkbox', { name: /^Startversie/ }).check();
  await page.getByRole('button', { name: 'Controleren en uploaden' }).click();
  const dialog = page.getByRole('dialog', { name: 'Configuratie uploaden?' });
  await expect(dialog).toContainText('bestaat al en wordt vervangen');
  await dialog.getByRole('button', { name: 'Annuleren' }).click();
  expect(sent).toHaveLength(0);

  await file.setInputFiles({
    name: 'ParityDB-3.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('ParityDB', '3_c'),
  });
  await expect(page.getByText('Geldig archief')).toBeVisible();
  await expect(page.getByText('ParityDB 3_c')).toBeVisible();
  await page.getByRole('button', { name: 'Controleren en uploaden' }).click();
  await expect(dialog).toContainText('jdbc/main');
  await expect(dialog).toContainText('startversie');
  await dialog.getByRole('button', { name: 'Uploaden' }).click();
  await expect(page.getByRole('heading', { name: 'Configuratie opgeslagen' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Versies bekijken' })).toBeVisible();
  expect(sent).toHaveLength(1);
  const body = sent[0].postDataBuffer()!.toString('latin1');
  for (const field of [
    'datasource',
    'multiple_configs',
    'activate_config',
    'automatic_reload',
    'file',
  ])
    expect(body).toContain(`name="${field}"`);
  await page.getByRole('button', { name: 'Nu herladen' }).click();
  await page
    .getByRole('dialog', { name: 'Configuratie herladen?' })
    .getByRole('button', { name: 'Herladen' })
    .click();
  await expect(
    page.getByText('Frank heeft het herladen van “ParityDB” geaccepteerd'),
  ).toBeVisible();
});

test('upload: a server-side refusal is shown as insufficient rights', async ({ page }) => {
  await mockApi(page, {
    uploadStatus: 500,
    uploadBody: { error: 'Access Denied', status: 'Internal Server Error' },
  });
  await page.goto(path + '#/configurations/upload');
  await page.getByLabel('kies een bestand').setInputFiles({
    name: 'New.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('New', '1'),
  });
  await page.getByRole('button', { name: 'Controleren en uploaden' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Uploaden' }).click();
  await expect(page.getByRole('alert')).toContainText('Je rol mag geen configuraties uploaden');
});

test('versions: a configuration without a loaded version offers loading, not a no-op reload', async ({
  page,
}) => {
  const sent = await mockApi(page, {
    versions: versions.map((version) => ({ ...version, loaded: false })),
  });
  await page.goto(path + '#/configurations/manage/ParityDB');
  await expect(page.getByText('Deze configuratie is niet geladen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Herladen' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Nu laden' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Configuratie laden?');
  await dialog.getByRole('button', { name: 'Laden', exact: true }).click();
  await expect(page.getByText(/Frank heeft het laden van/)).toBeVisible();
  expect(sent.map((r) => [r.method(), new URL(r.url()).pathname])).toEqual([
    ['PUT', '/iaf/api/configurations'],
  ]);
  expect(sent[0].postDataJSON()).toEqual({ action: 'reload', configurations: ['ParityDB'] });
});

test('observer: functions stay findable but mutations are unavailable', async ({ page }) => {
  const sent = await mockApi(page, { links: READ });
  await page.goto(path + '#/configurations/manage');
  await expect(page.getByRole('heading', { name: 'Configuraties', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Configuratie uploaden' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Acties voor ParityDir' }).click();
  const reload = page.getByRole('menuitem', { name: /Herladen/ });
  await expect(reload).toHaveAttribute('aria-disabled', 'true');
  await expect(reload).toContainText('Niet toegestaan voor jouw rol');
  await reload.click({ force: true });
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'ParityDB' }).click();
  await expect(page.getByRole('heading', { name: 'Versies van ParityDB' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Herladen' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Acties voor versie 2_b' }).click();
  await expect(page.getByRole('menuitem', { name: /Versie verwijderen/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.getByRole('menuitem', { name: /Downloaden/ })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await page.goto(path + '#/configurations/upload');
  await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
  expect(sent).toHaveLength(0);
});

test('XML: shareable name, adapter and loaded/original choice', async ({ page }) => {
  const requests: string[] = [];
  await mockApi(page);
  page.on('request', (r) => {
    if (r.url().includes('/iaf/api/configurations/ParityDir')) requests.push(r.url());
  });
  await page.goto(path + '#/configurations?name=ParityDir&adapter=Beta');
  await expect(page.getByRole('heading', { name: 'Configuratie-XML' })).toBeVisible();
  await expect(page.getByText('gemarkeerd op regel 5')).toBeVisible();
  await expect(page.locator('.xml__line--hit')).toHaveCount(2);
  await page.getByRole('button', { name: 'Oorspronkelijk' }).click();
  await expect(page).toHaveURL(/loaded=false/);
  await expect(page.getByRole('button', { name: 'Oorspronkelijk' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0]).toContain('loadedConfiguration=true');
  expect(requests[1]).not.toContain('loadedConfiguration');
  await page.getByLabel('Configuratie', { exact: true }).selectOption('');
  await expect(page).not.toHaveURL(/adapter=/);
});

test('task: open configuration upload via keyboard search and via the overview, at 390px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mockApi(page);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Upload Config');
  const option = page.getByRole('listbox', { name: 'Zoekresultaten' }).getByRole('option').first();
  await expect(option).toContainText('Configuratie uploaden');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/configurations\/upload$/);
  await page.goto(path + '#/configurations/manage');
  await expect(page.getByRole('heading', { name: 'Configuraties', level: 1 })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole('link', { name: 'Configuratie uploaden' }).click();
  await expect(
    page.getByRole('heading', { name: 'Configuratie uploaden', level: 1 }),
  ).toBeVisible();
});

test('upload: a brand-new configuration can be loaded right away after confirmation', async ({
  page,
}) => {
  const sent = await mockApi(page, { uploadBody: { 'Fresh: 1': 'loaded' } });
  await page.goto(path + '#/configurations/upload');
  await page.getByLabel('kies een bestand').setInputFiles({
    name: 'Fresh.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('Fresh', '1'),
  });
  await page.getByRole('button', { name: 'Controleren en uploaden' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Uploaden' }).click();
  await expect(
    page.getByText('Een nieuwe configuratie draait pas nadat Frank haar laadt.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Nu laden' }).click();
  const dialog = page.getByRole('dialog', { name: 'Configuratie laden?' });
  await expect(dialog).toContainText('Fresh');
  await dialog.getByRole('button', { name: 'Laden' }).click();
  await expect(page.getByText('Frank heeft het laden van “Fresh” geaccepteerd')).toBeVisible();
  expect(sent.map((r) => [r.method(), new URL(r.url()).pathname])).toEqual([
    ['POST', '/iaf/api/configurations'],
    ['PUT', '/iaf/api/configurations'],
  ]);
  expect(sent[1].postDataJSON()).toEqual({ action: 'reload', configurations: ['Fresh'] });
});
