import { expect, Page, Request, test } from '@playwright/test';
import { pick } from './ff';

// Clusterselectie (A7): een losse console met twee workers die dezelfde instance.name hebben.
// De mock houdt het sessiedoel bij zoals Frank 10.3.0 (POST /cluster/members {id}).

const path = '/iaf/gui/';
const PERMISSIONS = [
  'getAdapters',
  'getAdapterStatistics',
  'getLogDirectory',
  'testPipeLine',
  'browseMessages',
  'browseMessage',
  'updateAdapter',
];

const members = [
  {
    id: 'aaaa-1',
    name: 'FrankCluster',
    address: 'frank-console-vibe-cluster-frank-1.frank-console-vibe-cluster_bus:5701',
    type: 'worker',
    attributes: { name: 'host-one', version: '10.3.0' },
  },
  {
    id: 'bbbb-2',
    name: 'FrankCluster',
    address: 'frank-console-vibe-cluster-frank-2.frank-console-vibe-cluster_bus:5701',
    type: 'worker',
    attributes: { name: 'host-two', version: '10.3.0' },
  },
];

const adaptersFor = (id: string) => ({
  'Payments/Echo': {
    configuration: 'Payments',
    name: id === 'aaaa-1' ? 'EchoOnOne' : 'EchoOnTwo',
    state: 'started',
    started: true,
    configured: true,
    upSince: 1_700_000_000_000,
    messagesProcessed: id === 'aaaa-1' ? 11 : 22,
    messagesInError: 0,
    errorStoreMessageCount: id === 'aaaa-1' ? 0 : 3,
    receivers: [
      {
        name: 'r',
        state: 'started',
        transactionalStores:
          id === 'aaaa-1' ? {} : { ERROR: { name: 'Error', numberOfMessages: 3 } },
      },
    ],
  },
});

interface Mock {
  target: string | null;
  posts: string[];
  /** Calls in volgorde, met het doel waarop ze uitkwamen. */
  calls: string[];
  /** Wijzigingen (PUT) met het doel waarop ze uitkwamen. */
  puts: string[];
}

async function mockCluster(
  page: Page,
  options: { cluster?: boolean; hang?: string } = {},
): Promise<Mock> {
  const mock: Mock = { target: null, posts: [], calls: [], puts: [] };
  const cluster = options.cluster ?? true;
  await page.route('**/iaf/api/**', async (route) => {
    const request: Request = route.request();
    const url = new URL(request.url());
    const name = url.pathname.replace(/.*\/iaf\/api\//, '');
    if (name === 'cluster/members') {
      if (!cluster) return route.fulfill({ status: 404 });
      if (request.method() === 'POST') {
        mock.target = (request.postDataJSON() as { id: string }).id;
        mock.posts.push(mock.target);
        return route.fulfill({ status: 202, body: '' });
      }
      const selected = mock.target ?? members[0].id;
      return route.fulfill({
        json: members.map((m) => ({ ...m, selectedMember: m.id === selected })),
      });
    }
    const target = mock.target ?? members[0].id;
    mock.calls.push(`${name}@${target}`);
    if (request.method() === 'PUT') {
      mock.puts.push(`${name}@${target}`);
      return route.fulfill({ status: 202, json: {} });
    }
    if (name === 'server/info')
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '' },
          instance: { name: 'Unavailable', version: '' },
          'dtap.stage': '',
          userName: 'admin',
        },
      });
    if (name === 'securityitems')
      // De losse console geeft 503 mét rollenlijst terug.
      return route.fulfill({
        status: 503,
        json: { securityRoles: [{ name: 'IbisTester', allowed: true }] },
      });
    if (name === '' && url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: PERMISSIONS.map((link) => ({ name: link, roles: ['IbisTester'] })) },
      });
    if (options.hang === target && (name === 'adapters' || name === 'server/configurations'))
      return; // nooit beantwoord: de console moet dit member na de timeout loslaten
    if (name === 'server/configurations')
      return route.fulfill({ json: [{ name: 'Payments', state: 'STARTED' }] });
    if (name === 'adapters') return route.fulfill({ json: adaptersFor(target) });
    // Zoals de Hazelcast-gateway: een onbekende adapter geeft 500, geen 404.
    if (name.endsWith('/statistics')) return route.fulfill({ status: 500, body: 'Error' });
    return route.fulfill({ status: 404 });
  });
  return mock;
}

test('lands on All instances; a timeout stays isolated and shows partial data', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const mock = await mockCluster(page, { hang: 'bbbb-2' });
  await page.goto(path);
  await expect(page).toHaveURL(/#\/status\?member=all$/);
  await expect(page.getByTestId('instance-badge')).toContainText('All instances');
  // Geen DTAP-chip met alleen een stip als dtap.stage leeg is.
  await expect(page.locator('wf-dtap-chip')).toHaveCount(0);
  await expect(page.getByText('EchoOnOne').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('partial-banner')).toContainText(
    'FrankCluster (frank-console-vibe-cluster-frank-2) did not answer',
  );
  await expect(page.getByText('EchoOnTwo')).toHaveCount(0);
  // Groepen tellen het stille member mee: geen groen '1/1 running'.
  await expect(page.getByText('1/1 running')).toHaveCount(0);
  await page.getByRole('button', { name: 'EchoOnOne', exact: true }).click();
  await expect(page.getByRole('region', { name: 'EchoOnOne', exact: true })).toContainText(
    /No data from\s*FrankCluster \(frank-console-vibe-cluster-frank-2\)/,
  );
  const breakdown = page.getByTestId('instance-breakdown');
  await expect(
    breakdown.getByRole('row', { name: /frank-console-vibe-cluster-frank-1/ }),
  ).toContainText('Reachable');
  await expect(
    breakdown.getByRole('row', { name: /frank-console-vibe-cluster-frank-2/ }),
  ).toContainText('Timed out');
  // Het overzicht Instances hergebruikt de data; geen nieuwe ronde binnen de cachetijd.
  const adapterCalls = mock.calls.filter((c) => c.startsWith('adapters@aaaa-1')).length;
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Instances' })
    .click();
  await expect(page).toHaveURL(/#\/instances\?member=all$/);
  await expect(page.getByRole('heading', { name: 'Instances', level: 1 })).toBeVisible();
  const instances = page.getByRole('table', { name: 'Instances' });
  const one = instances.getByRole('row', {
    name: /FrankCluster \(frank-console-vibe-cluster-frank-1\)/,
  });
  const two = instances.getByRole('row', {
    name: /FrankCluster \(frank-console-vibe-cluster-frank-2\)/,
  });
  await expect(one.getByText('Reachable')).toBeVisible();
  await expect(one.getByText('host-one')).toBeVisible();
  await expect(two.getByText('host-two')).toBeVisible();
  await expect(two.getByText('Timed out')).toBeVisible({ timeout: 20_000 });
  // Rij kiezen opent het detailpaneel met de link naar Adapter Status van die instantie.
  await one
    .getByRole('button', { name: 'FrankCluster (frank-console-vibe-cluster-frank-1)' })
    .click();
  await expect(page.getByTestId('instance-detail')).toContainText('host-one');
  await expect(page.getByRole('link', { name: 'Open Adapter Status' })).toHaveAttribute(
    'href',
    /#\/status\?member=frank-console-vibe-cluster-frank-1$/,
  );
  await expect(
    page.getByText(/Partial data: FrankCluster \(frank-console-vibe-cluster-frank-2\)/),
  ).toBeVisible();
  const cells = page.getByRole('row', { name: /Payments/ }).getByRole('cell');
  await expect(cells.nth(0)).toContainText('Running');
  await expect(cells.nth(0)).toContainText('11 processed');
  await expect(cells.nth(1)).toContainText('No data');
  // De matrixcel linkt naar die configuratie op dat member.
  await expect(
    page.getByRole('link', {
      name: 'Payments on FrankCluster (frank-console-vibe-cluster-frank-1): Running',
    }),
  ).toHaveAttribute(
    'href',
    /#\/status\?configuration=Payments&member=frank-console-vibe-cluster-frank-1$/,
  );
  expect(mock.calls.filter((c) => c.startsWith('adapters@aaaa-1')).length).toBe(adapterCalls);
  expect(mock.posts).toContain('bbbb-2');
});

test('All instances: replicas grouped, error store opens on the owning instance', async ({
  page,
}) => {
  test.setTimeout(45_000);
  await mockCluster(page);
  await page.goto(path + '#/status?member=all');
  await page.getByRole('button', { name: 'EchoOnTwo', exact: true }).click();
  const group = page
    .getByRole('region', { name: 'EchoOnTwo', exact: true })
    .getByTestId('replica-group');
  await expect(group).toContainText('1/2 running');
  await expect(group).toContainText(
    /Not deployed on\s*FrankCluster \(frank-console-vibe-cluster-frank-1\)/,
  );
  await expect(page).toHaveURL(/adapter=EchoOnTwo/);
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  await expect(page.locator('.attention-list')).toContainText(
    'on FrankCluster (frank-console-vibe-cluster-frank-2)',
  );
  // Plat: een rij per instantie met de instantie erbij.
  await pick(page.getByRole('radio', { name: 'Per instance', exact: true }));
  await expect(page).toHaveURL(/view=flat/);
  await expect(page.getByTestId('adapter-table')).toContainText(
    'FrankCluster (frank-console-vibe-cluster-frank-2)',
  );
  const row = page.getByRole('region', { name: 'EchoOnTwo', exact: true });
  await expect(row.getByTestId('row-instance')).toHaveText(
    'FrankCluster (frank-console-vibe-cluster-frank-2)',
  );
  const store = row.getByRole('link', { name: /^Error store \d+ of EchoOnTwo/ });
  await expect(store).toHaveAttribute('href', /member=frank-console-vibe-cluster-frank-2/);
  await store.click();
  await expect(page).toHaveURL(
    /#\/Payments\/adapters\/EchoOnTwo\/receivers\/r\/stores\/Error\?member=frank-console-vibe-cluster-frank-2$/,
  );
  await expect(page.getByTestId('instance-badge')).toContainText('host-two');
});

test('All instances: an action from a row goes to that instance and names it', async ({ page }) => {
  test.setTimeout(45_000);
  const mock = await mockCluster(page);
  await page.goto(path + '#/status?member=all&view=flat');
  await page.getByRole('button', { name: 'EchoOnTwo', exact: true }).click();
  const row = page.getByRole('region', { name: 'EchoOnTwo', exact: true });
  await expect(row.getByTestId('row-instance')).toHaveText(
    'FrankCluster (frank-console-vibe-cluster-frank-2)',
  );
  await row.getByRole('button', { name: 'Stop adapter' }).click();
  const confirm = page.getByRole('dialog', { name: 'Stop adapter?' });
  await expect(confirm.getByTestId('confirm-instance')).toContainText(
    'FrankCluster (frank-console-vibe-cluster-frank-2)',
  );
  // Impactvoorbeeld noemt de instantie die de actie raakt.
  await expect(confirm.getByTestId('impact')).toContainText(
    'Runs on instance FrankCluster (frank-console-vibe-cluster-frank-2) only.',
  );
  expect(mock.puts).toEqual([]);
  await confirm.getByRole('button', { name: 'Stop adapter' }).click();
  await expect.poll(() => mock.puts).toEqual(['configurations/Payments/adapters/EchoOnTwo@bbbb-2']);
});

test('All instances: per-instance pages ask for an instance instead of picking one', async ({
  page,
}) => {
  const mock = await mockCluster(page);
  await page.goto(path + '#/logging?member=all');
  await expect(page.getByTestId('instance-picker')).toBeVisible();
  expect(mock.calls.some((c) => c.startsWith('logging'))).toBe(false);
  await page
    .getByRole('button', {
      name: 'Open Logging on FrankCluster (frank-console-vibe-cluster-frank-2)',
    })
    .click();
  await expect(page).toHaveURL(/#\/logging\?member=frank-console-vibe-cluster-frank-2$/);
  await expect(page.getByTestId('instance-badge')).toContainText('host-two');
  // Terug naar alle instanties via de wisselaar.
  await page.getByTestId('instance-badge').click();
  await page.getByTestId('switch-all').click();
  await expect(page).toHaveURL(/#\/logging\?member=all$/);
  await expect(page.getByTestId('instance-picker')).toBeVisible();
});

test('switching instance keeps the page, reloads its data and carries ?member in links', async ({
  page,
}) => {
  const mock = await mockCluster(page);
  await page.goto(path + '#/status?member=frank-console-vibe-cluster-frank-1');
  await expect(page.getByText('EchoOnOne').first()).toBeVisible();
  const badge = page.getByTestId('instance-badge');
  await expect(badge).toContainText('FrankCluster (frank-console-vibe-cluster-frank-1)');
  await expect(badge).toContainText('host-one');
  await expect(badge).toContainText(
    'frank-console-vibe-cluster-frank-1.frank-console-vibe-cluster_bus:5701',
  );
  // Escape sluit de wisselaar en geeft de focus terug aan de badge.
  await badge.click();
  await expect(page.locator('#instance-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#instance-menu')).toBeHidden();
  await expect(badge).toBeFocused();
  // Klikken buiten het menu sluit het ook.
  await badge.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(page.locator('#instance-menu')).toBeHidden();
  await badge.click();
  // Dubbele namen: de host is het label, met bereikbaarheid erbij.
  await expect(page.locator('#instance-menu')).toContainText('Reachable');
  await page
    .locator('#instance-menu')
    .getByRole('button', { name: /^frank-console-vibe-cluster-frank-2/ })
    .click();
  await expect(page).toHaveURL(/#\/status\?member=frank-console-vibe-cluster-frank-2$/);
  await expect(page.getByText('EchoOnTwo').first()).toBeVisible();
  await expect(badge).toContainText('host-two');
  expect(mock.posts.at(-1)).toBe('bbbb-2');
  // Alle data na de wissel kwam van member 2.
  expect(mock.calls.filter((c) => c.startsWith('adapters')).at(-1)).toBe('adapters@bbbb-2');
  // Menu-links dragen het member mee.
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Logging' }),
  ).toHaveAttribute('href', /#\/logging\?member=frank-console-vibe-cluster-frank-2$/);
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Statistics' })
    .click();
  await expect(page).toHaveURL(/#\/statistics\?member=frank-console-vibe-cluster-frank-2$/);
  await expect(badge).toContainText('host-two');
  // Een andere tab verzet het gedeelde sessiedoel: de volgende call zet het eerst terug.
  await page.evaluate(() => new BroadcastChannel('frank-cluster-target').postMessage('aaaa-1'));
  mock.target = 'aaaa-1';
  const before = mock.posts.length;
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Adapter Status' })
    .click();
  await expect(page.getByText('EchoOnTwo').first()).toBeVisible();
  expect(mock.posts.slice(before)).toContain('bbbb-2');
});

test('a deep link with member targets that member before any data is fetched', async ({ page }) => {
  const mock = await mockCluster(page);
  await page.goto(path + '#/status?configuration=Payments&member=host-two');
  await expect(page.getByText('EchoOnTwo').first()).toBeVisible();
  // Containernaam wordt opgelost en vervangen door de stabiele sleutel.
  await expect(page).toHaveURL(/member=frank-console-vibe-cluster-frank-2/);
  const firstAdapters = mock.calls.find((c) => c.startsWith('adapters'));
  expect(firstAdapters).toBe('adapters@bbbb-2');
  await page.keyboard.press('Control+k');
  await page
    .getByRole('combobox', { name: 'Search page, configuration or adapter' })
    .fill('host-one');
  await expect(
    page.getByRole('option', { name: /FrankCluster \(frank-console-vibe-cluster-frank-1\)/ }),
  ).toBeVisible();
});

test('single instance: no badge, no Instances page, landing stays on Adapter Status', async ({
  page,
}) => {
  await mockCluster(page, { cluster: false });
  await page.goto(path);
  await expect(page).toHaveURL(/#\/status$/);
  await expect(page.getByText('EchoOnOne').first()).toBeVisible();
  await expect(page.getByTestId('instance-badge')).toHaveCount(0);
  await expect(page.getByText('All instances')).toHaveCount(0);
  await expect(page.getByTestId('instance-breakdown')).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Instances' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Logging' }),
  ).toHaveAttribute('href', /#\/logging$/);
});

test('palette: >stop opens the confirmation and stops the adapter on its own instance', async ({
  page,
}) => {
  test.setTimeout(45_000);
  const mock = await mockCluster(page);
  await page.goto(path + '#/status?member=all');
  await expect(page.getByText('EchoOnTwo').first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('ControlOrMeta+k');
  const field = page.getByRole('combobox', { name: 'Search page, configuration or adapter' });
  await field.fill('>stop two');
  const options = page.getByRole('listbox').getByRole('option');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Stop adapter EchoOnTwo');
  await expect(options.first()).toContainText('FrankCluster (frank-console-vibe-cluster-frank-2)');
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Stop adapter?' });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByTestId('confirm-instance')).toContainText(
    'FrankCluster (frank-console-vibe-cluster-frank-2)',
  );
  await expect(confirm).toContainText('EchoOnTwo');
  // Niets gemuteerd vóór de bevestiging.
  expect(mock.puts).toEqual([]);
  await confirm.getByRole('button', { name: 'Stop adapter' }).click();
  await expect.poll(() => mock.puts).toEqual(['configurations/Payments/adapters/EchoOnTwo@bbbb-2']);
  await expect(page.getByTestId('palette-notice')).toContainText('Frank accepted the command');
});

test('palette: recent items name their instance', async ({ page }) => {
  test.setTimeout(45_000);
  await mockCluster(page);
  await page.goto(
    path +
      '#/status?configuration=Payments&adapter=EchoOnOne&member=frank-console-vibe-cluster-frank-1',
  );
  await expect(page.getByText('EchoOnOne').first()).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('ControlOrMeta+k');
  const recent = page.getByRole('group', { name: 'Recent' });
  await expect(recent.getByRole('option').first()).toContainText('EchoOnOne');
  await expect(recent.getByRole('option').first()).toContainText(
    'FrankCluster (frank-console-vibe-cluster-frank-1)',
  );
});
