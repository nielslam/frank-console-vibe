import { expect, Page, Request, test } from '@playwright/test';
import { configurationZip } from './zip';
import { chooseOption, pick, setChecked } from './ff';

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
  { name: 'Broken', type: 'DirectoryClassLoader', state: 'STOPPED', exception: 'XML invalid' },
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
  await expect(page.getByRole('heading', { name: 'Manage Configurations', level: 1 })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('searchbox', { name: 'Search configuration' })).toHaveValue('parity');
  await page.getByRole('searchbox', { name: 'Search configuration' }).fill('broken');
  await expect(page).toHaveURL(/q=broken/);
  await expect(page.getByText('XML invalid')).toBeVisible();
  await expect(page.getByText('Error while loading')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search configuration' }).fill('');

  // Actiemenu met toetsenbord: openen met pijl omlaag, sluiten met Escape.
  const menu = page.getByRole('button', { name: 'Actions for ParityDir' });
  await menu.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Show XML' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(page.getByRole('menu')).toBeHidden();

  // Herladen: eerst bevestiging met doel en gevolg; annuleren verstuurt niets.
  await menu.click();
  await page.getByRole('menuitem', { name: 'Reload' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reload configuration?' });
  await expect(dialog).toContainText('ParityDir');
  await expect(dialog).toContainText('briefly unavailable');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(sent).toHaveLength(0);
  await menu.click();
  await page.getByRole('menuitem', { name: 'Reload' }).click();
  await dialog.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'accepted' })).toBeVisible();
  expect(sent.map((r) => [r.method(), new URL(r.url()).pathname, r.postDataJSON()])).toEqual([
    ['PUT', '/iaf/api/configurations/ParityDir', { action: 'reload' }],
  ]);

  // Volledig herladen staat in “Meer acties”.
  await page.getByRole('button', { name: 'More configuration actions' }).click();
  await page.getByRole('menuitem', { name: 'Reload all configurations' }).click();
  const full = page.getByRole('dialog', { name: 'Reload all configurations?' });
  await expect(full).toContainText('Whole instance');
  await full.getByRole('button', { name: 'Reload all' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].postDataJSON()).toEqual({ action: 'fullreload' });
});

test('versions: compare via a shareable URL, activate and delete only after confirmation', async ({
  page,
}) => {
  const sent = await mockApi(page);
  await page.goto(path + '#/configurations/manage');
  await page.getByRole('link', { name: 'ParityDB' }).click();
  await expect(page.getByRole('heading', { name: 'Versions of ParityDB' })).toBeVisible();
  await expect(page).toHaveURL(/#\/configurations\/manage\/ParityDB$/);
  const rows = page.getByRole('row');
  await expect(rows.nth(1)).toContainText('2_b');
  await expect(rows.nth(2)).toContainText('Running');
  await expect(rows.nth(2)).toContainText('Active version');

  await page.getByRole('button', { name: 'Actions for version 2_b' }).click();
  await page.getByRole('menuitem', { name: 'Compare with running version' }).click();
  await expect(page).toHaveURL(/compare=1_a,2_b/);
  await expect(page.getByText('2 files changed')).toBeVisible();
  await expect(page.getByText('Added:').first()).toBeAttached();
  await expect(
    page.locator('.diff__line--add').filter({ hasText: 'EchoV2' }).first(),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByText('2 files changed')).toBeVisible();

  await page.getByRole('button', { name: 'Actions for version 2_b' }).click();
  await page.getByRole('menuitem', { name: 'Make active version' }).click();
  const activate = page.getByRole('dialog', { name: 'Change active version?' });
  await expect(activate).toContainText('Version 1_a loses that mark');
  await activate.getByRole('button', { name: 'Make active version' }).click();
  await expect(page.getByRole('button', { name: 'Reload now' })).toBeVisible();

  await page.getByRole('button', { name: 'Actions for version 1_a' }).click();
  await page.getByRole('menuitem', { name: 'Delete version' }).click();
  const remove = page.getByRole('dialog', { name: 'Delete version?' });
  await expect(remove).toContainText('This version is running now');
  await remove.getByRole('button', { name: 'Delete' }).click();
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
  await page.getByRole('link', { name: 'Upload Configuration' }).click();
  await expect(
    page.getByRole('heading', { name: 'Upload Configuration', level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('combobox', { name: /Datasource$/ })).toContainText('jdbc/main');
  const file = page.locator('ff-file-drop-area input[type=file]');

  await file.setInputFiles({
    name: 'gateway.yaml',
    mimeType: 'text/yaml',
    buffer: Buffer.from('a: 1'),
  });
  await expect(page.getByRole('alert')).toContainText(
    'This file type is not supported (.yaml)',
  );
  await file.setInputFiles({
    name: 'kapot.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('not a zip'),
  });
  await expect(page.getByRole('alert')).toContainText('not a valid zip archive');

  // Bestaande versie zonder startvlag: Frank zou weigeren, dus blokkeren we vooraf.
  await setChecked(page.getByRole('checkbox', { name: /^Active version/ }), false);
  await file.setInputFiles({
    name: 'ParityDB-2.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('ParityDB', '2_b'),
  });
  await expect(page.getByText('Version already exists')).toBeVisible();
  await page.getByRole('button', { name: 'Check and upload' }).click();
  await expect(page.getByRole('alert')).toContainText('Version 2_b of ParityDB already exists');
  await expect(page.getByRole('dialog')).toBeHidden();

  // Met startvlag vervangt Frank de versie: dat staat expliciet in de bevestiging.
  await setChecked(page.getByRole('checkbox', { name: /^Active version/ }), true);
  await page.getByRole('button', { name: 'Check and upload' }).click();
  const dialog = page.getByRole('dialog', { name: 'Upload configuration?' });
  await expect(dialog).toContainText('already exists and is replaced');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(sent).toHaveLength(0);

  await file.setInputFiles({
    name: 'ParityDB-3.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('ParityDB', '3_c'),
  });
  await expect(page.getByText('Valid archive')).toBeVisible();
  await expect(page.getByText('ParityDB 3_c')).toBeVisible();
  await page.getByRole('button', { name: 'Check and upload' }).click();
  await expect(dialog).toContainText('jdbc/main');
  await expect(dialog).toContainText('active version');
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByRole('heading', { name: 'Configuration saved' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View versions' })).toBeVisible();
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
  await page.getByRole('button', { name: 'Reload now' }).click();
  await page
    .getByRole('dialog', { name: 'Reload configuration?' })
    .getByRole('button', { name: 'Reload' })
    .click();
  await expect(
    page.getByText('Frank accepted reloading “ParityDB”'),
  ).toBeVisible();
});

test('upload: a server-side refusal is shown as insufficient rights', async ({ page }) => {
  await mockApi(page, {
    uploadStatus: 500,
    uploadBody: { error: 'Access Denied', status: 'Internal Server Error' },
  });
  await page.goto(path + '#/configurations/upload');
  await page.locator('ff-file-drop-area input[type=file]').setInputFiles({
    name: 'New.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('New', '1'),
  });
  await page.getByRole('button', { name: 'Check and upload' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByRole('alert')).toContainText('Your role may not upload configurations');
});

test('versions: a configuration without a loaded version offers loading, not a no-op reload', async ({
  page,
}) => {
  const sent = await mockApi(page, {
    versions: versions.map((version) => ({ ...version, loaded: false })),
  });
  await page.goto(path + '#/configurations/manage/ParityDB');
  await expect(page.getByText('This configuration is not loaded.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Load now' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Load configuration?');
  await dialog.getByRole('button', { name: 'Load', exact: true }).click();
  await expect(page.getByText(/Frank accepted loading/)).toBeVisible();
  expect(sent.map((r) => [r.method(), new URL(r.url()).pathname])).toEqual([
    ['PUT', '/iaf/api/configurations'],
  ]);
  expect(sent[0].postDataJSON()).toEqual({ action: 'reload', configurations: ['ParityDB'] });
});

test('observer: functions stay findable but mutations are unavailable', async ({ page }) => {
  const sent = await mockApi(page, { links: READ });
  await page.goto(path + '#/configurations/manage');
  await expect(page.getByRole('heading', { name: 'Manage Configurations', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Upload Configuration' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Actions for ParityDir' }).click();
  const reload = page.getByRole('menuitem', { name: /Reload/ });
  await expect(reload).toHaveAttribute('aria-disabled', 'true');
  await expect(reload).toContainText('Not allowed for your role');
  await reload.click({ force: true });
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'ParityDB' }).click();
  await expect(page.getByRole('heading', { name: 'Versions of ParityDB' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Actions for version 2_b' }).click();
  await expect(page.getByRole('menuitem', { name: /Delete version/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.getByRole('menuitem', { name: /Download/ })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await page.goto(path + '#/configurations/upload');
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  expect(sent).toHaveLength(0);
});

test('XML: shareable name, adapter and loaded/original choice', async ({ page }) => {
  const requests: string[] = [];
  const stylesheets: string[] = [];
  await mockApi(page);
  page.on('request', (r) => {
    if (r.url().includes('/iaf/api/configurations/ParityDir')) requests.push(r.url());
    if (r.resourceType() === 'stylesheet') stylesheets.push(r.url());
  });
  await page.goto(path + '#/configurations?name=ParityDir&adapter=Beta');
  await expect(page.getByRole('heading', { name: 'Show Configuration' })).toBeVisible();
  await expect(page.getByText('highlighted on line 5')).toBeVisible();
  const viewer = page.locator('app-xml-editor');
  await expect(viewer.locator('.xml-adapter-highlight')).toHaveCount(2);
  await expect(viewer.locator('.view-lines')).toHaveCSS('position', 'absolute');
  const tag = viewer.locator('.view-line span', { hasText: /^Adapter$/ }).first();
  const attribute = viewer.locator('.view-line span', { hasText: /^name$/ }).first();
  const value = viewer.locator('.view-line span[class^="mtk"]', { hasText: /"Beta"/ }).first();
  await expect(tag).toBeVisible();
  await expect(attribute).toBeVisible();
  await expect(value).toBeVisible();
  const tokenColors = await Promise.all(
    [tag, attribute, value].map((token) => token.evaluate((el) => getComputedStyle(el).color)),
  );
  expect(new Set(tokenColors).size).toBe(3);
  expect(stylesheets.some((url) => new URL(url).pathname.endsWith('/monaco.css'))).toBe(false);
  await pick(page.getByRole('radio', { name: 'Original' }));
  await expect(page).toHaveURL(/loaded=false/);
  await expect(page.getByRole('radio', { name: 'Original' })).toBeChecked();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0]).toContain('loadedConfiguration=true');
  expect(requests[1]).not.toContain('loadedConfiguration');
  await expect(value).toBeVisible();
  await chooseOption(page, 'Configuration', 'All configurations');
  await expect(page).not.toHaveURL(/adapter=/);
});

test('task: open configuration upload via keyboard search and via the overview, at 390px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mockApi(page);
  await page.goto(path + '#/status');
  await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Upload Config');
  const option = page.getByRole('listbox', { name: 'Search results' }).getByRole('option').first();
  await expect(option).toContainText('Upload Configuration');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/configurations\/upload$/);
  await page.goto(path + '#/configurations/manage');
  await expect(page.getByRole('heading', { name: 'Manage Configurations', level: 1 })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole('link', { name: 'Upload Configuration' }).click();
  await expect(
    page.getByRole('heading', { name: 'Upload Configuration', level: 1 }),
  ).toBeVisible();
});

test('upload: a brand-new configuration can be loaded right away after confirmation', async ({
  page,
}) => {
  const sent = await mockApi(page, { uploadBody: { 'Fresh: 1': 'loaded' } });
  await page.goto(path + '#/configurations/upload');
  await page.locator('ff-file-drop-area input[type=file]').setInputFiles({
    name: 'Fresh.zip',
    mimeType: 'application/zip',
    buffer: configurationZip('Fresh', '1'),
  });
  await page.getByRole('button', { name: 'Check and upload' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Upload' }).click();
  await expect(
    page.getByText('A new configuration only runs after Frank loads it.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Load now' }).click();
  const dialog = page.getByRole('dialog', { name: 'Load configuration?' });
  await expect(dialog).toContainText('Fresh');
  await dialog.getByRole('button', { name: 'Load' }).click();
  await expect(page.getByText('Frank accepted loading “Fresh”')).toBeVisible();
  expect(sent.map((r) => [r.method(), new URL(r.url()).pathname])).toEqual([
    ['POST', '/iaf/api/configurations'],
    ['PUT', '/iaf/api/configurations'],
  ]);
  expect(sent[1].postDataJSON()).toEqual({ action: 'reload', configurations: ['Fresh'] });
});
