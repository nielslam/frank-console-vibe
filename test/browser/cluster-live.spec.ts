import { expect, test } from '@playwright/test';
import { pick } from './ff';

// Live tegen de lokale clusteropzet (compose.cluster.yml): losse console op 18090 met twee
// Frank!Framework-replica's. Alleen met FRANK_CLUSTER=1; zie README.

const path = '/iaf/gui/';
test.use({ httpCredentials: { username: 'admin', password: 'admin' } });

test('lists both replicas and fetches data per member', async ({ page }) => {
  test.setTimeout(60_000);
  const api = await page.request.get('/iaf/api/cluster/members?type=worker');
  const workers = (await api.json()) as Array<{ id: string; address: string }>;
  expect(workers.length).toBeGreaterThanOrEqual(2);

  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/iaf/api/cluster/members'))
      posts.push((request.postDataJSON() as { id: string }).id);
  });
  await page.goto(path + '#/instances?member=all');
  await expect(page).toHaveURL(/#\/instances\?member=all/);
  const cards = page.getByRole('table', { name: 'Instances' }).locator('tbody tr');
  await expect(cards).toHaveCount(workers.length);
  for (const worker of workers)
    await expect(page.getByText(worker.address, { exact: true }).first()).toBeVisible();
  await expect(cards.getByText('Reachable')).toHaveCount(workers.length, { timeout: 30_000 });
  // Het overzicht zette het doel per member, en daarna terug.
  for (const worker of workers) expect(posts).toContain(worker.id);
  await expect(page.getByRole('row', { name: /MessagesDemo/ }).getByRole('cell')).toHaveCount(
    workers.length,
  );

  // Wisselen naar replica 2 (de volgorde van de members ligt niet vast): Adapter Status laadt met data van dat member.
  await cards.filter({ hasText: 'frank-console-vibe-cluster-frank-2' }).getByRole('button').click();
  await page.getByRole('link', { name: 'Open Adapter Status' }).click();
  await expect(page).toHaveURL(/#\/status\?member=frank-console-vibe-cluster-frank-2/);
  await expect(page.getByRole('heading', { name: 'Adapter Status', level: 1 })).toBeVisible();
  await expect(page.getByTestId('instance-badge')).toContainText(
    'frank-console-vibe-cluster-frank-2',
  );
  const second = workers.find((w) => w.address.startsWith('frank-console-vibe-cluster-frank-2'))!;
  await expect
    .poll(async () => {
      const list = await (await page.request.get('/iaf/api/cluster/members?type=worker')).json();
      return list.find((m: { selectedMember: boolean }) => m.selectedMember)?.id;
    })
    .toBe(second.id);
});

test('All instances is the default and lists adapters from both replicas', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(path);
  await expect(page).toHaveURL(/#\/status\?member=all$/);
  await expect(page.getByTestId('instance-badge')).toContainText('All instances');
  await expect(page.getByTestId('instance-breakdown').getByText('Reachable')).toHaveCount(2, {
    timeout: 30_000,
  });
  const table = page.getByTestId('adapter-table');
  await expect(table.getByRole('row', { name: /InvoiceProcessor/ })).toContainText('2/2 running');
  await pick(page.getByRole('radio', { name: 'Per instance', exact: true }));
  for (const host of ['frank-console-vibe-cluster-frank-1', 'frank-console-vibe-cluster-frank-2'])
    await expect(
      table.getByRole('row', { name: new RegExp(`InvoiceProcessor.*${host}`) }),
    ).toBeVisible();
  // Statistieken: opgeteld over beide replica's.
  await page.goto(path + '#/statistics?member=all');
  await expect(page.getByTestId('answered')).toContainText('Based on 2 of 2 instances');
});
