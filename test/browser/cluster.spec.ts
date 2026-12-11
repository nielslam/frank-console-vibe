import { expect, Page, Request, test } from '@playwright/test';

// Clusterselectie (A7): een losse console met twee workers die dezelfde instance.name hebben.
// De mock houdt het sessiedoel bij zoals Frank 10.3.0 (POST /cluster/members {id}).

const path = '/iaf/gui/';
const PERMISSIONS = ['getAdapters', 'getAdapterStatistics', 'getLogDirectory', 'testPipeLine'];

const members = [
  {
    id: 'aaaa-1',
    name: 'FrankCluster',
    address: 'frank-cluster-frank-1.frank-cluster_bus:5701',
    type: 'worker',
    attributes: { name: 'host-one', version: '10.3.0' },
  },
  {
    id: 'bbbb-2',
    name: 'FrankCluster',
    address: 'frank-cluster-frank-2.frank-cluster_bus:5701',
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
    receivers: [],
  },
});

interface Mock {
  target: string | null;
  posts: string[];
  /** Calls in volgorde, met het doel waarop ze uitkwamen. */
  calls: string[];
}

async function mockCluster(
  page: Page,
  options: { cluster?: boolean; hang?: string } = {},
): Promise<Mock> {
  const mock: Mock = { target: null, posts: [], calls: [] };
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
    return route.fulfill({ status: 404 });
  });
  return mock;
}

test('lands on Instances with two same-named members; a timeout stays isolated', async ({
  page,
}) => {
  test.setTimeout(45_000);
  const mock = await mockCluster(page, { hang: 'bbbb-2' });
  await page.goto(path);
  await expect(page).toHaveURL(/#\/instances\?member=frank-cluster-frank-1$/);
  await expect(page.getByRole('heading', { name: 'Instances', level: 1 })).toBeVisible();
  const one = page.getByRole('article', { name: 'Instance FrankCluster (frank-cluster-frank-1)' });
  const two = page.getByRole('article', { name: 'Instance FrankCluster (frank-cluster-frank-2)' });
  await expect(one.getByText('Reachable')).toBeVisible();
  await expect(one.getByText('host-one')).toBeVisible();
  await expect(two.getByText('host-two')).toBeVisible();
  await expect(two.getByText('Timed out')).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByText(/Partial data: FrankCluster \(frank-cluster-frank-2\)/),
  ).toBeVisible();
  const cells = page.getByRole('row', { name: /Payments/ }).getByRole('cell');
  await expect(cells.nth(0)).toContainText('Running');
  await expect(cells.nth(0)).toContainText('11 processed');
  await expect(cells.nth(1)).toContainText('No data');
  // De matrixcel linkt naar die configuratie op dat member.
  await expect(
    page.getByRole('link', { name: 'Payments on FrankCluster (frank-cluster-frank-1): Running' }),
  ).toHaveAttribute('href', /#\/status\?configuration=Payments&member=frank-cluster-frank-1$/);
  // Na de rondgang staat het sessiedoel weer op het gekozen member.
  await expect.poll(() => mock.posts.at(-1)).toBe('aaaa-1');
  expect(mock.posts).toContain('bbbb-2');
});

test('switching instance keeps the page, reloads its data and carries ?member in links', async ({
  page,
}) => {
  const mock = await mockCluster(page);
  await page.goto(path + '#/status?member=frank-cluster-frank-1');
  await expect(page.getByText('EchoOnOne').first()).toBeVisible();
  const badge = page.getByTestId('instance-badge');
  await expect(badge).toContainText('FrankCluster (frank-cluster-frank-1)');
  await expect(badge).toContainText('host-one');
  await expect(badge).toContainText('frank-cluster-frank-1.frank-cluster_bus:5701');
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
    .getByRole('button', { name: /^frank-cluster-frank-2/ })
    .click();
  await expect(page).toHaveURL(/#\/status\?member=frank-cluster-frank-2$/);
  await expect(page.getByText('EchoOnTwo').first()).toBeVisible();
  await expect(badge).toContainText('host-two');
  expect(mock.posts.at(-1)).toBe('bbbb-2');
  // Alle data na de wissel kwam van member 2.
  expect(mock.calls.filter((c) => c.startsWith('adapters')).at(-1)).toBe('adapters@bbbb-2');
  // Menu-links dragen het member mee.
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Logging' }),
  ).toHaveAttribute('href', /#\/logging\?member=frank-cluster-frank-2$/);
  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Statistics' })
    .click();
  await expect(page).toHaveURL(/#\/statistics\?member=frank-cluster-frank-2$/);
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
  await expect(page).toHaveURL(/member=frank-cluster-frank-2/);
  const firstAdapters = mock.calls.find((c) => c.startsWith('adapters'));
  expect(firstAdapters).toBe('adapters@bbbb-2');
  await page.keyboard.press('Control+k');
  await page
    .getByRole('combobox', { name: 'Search page, configuration or adapter' })
    .fill('host-one');
  await expect(
    page.getByRole('option', { name: /FrankCluster \(frank-cluster-frank-1\)/ }),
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
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Instances' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Logging' }),
  ).toHaveAttribute('href', /#\/logging$/);
});
