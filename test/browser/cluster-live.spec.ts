import { expect, test } from '@playwright/test';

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
  await page.goto(path);
  await expect(page).toHaveURL(/#\/instances\?member=/);
  const cards = page.getByTestId('instance-card');
  await expect(cards).toHaveCount(workers.length);
  for (const worker of workers)
    await expect(page.getByText(worker.address, { exact: true }).first()).toBeVisible();
  await expect(cards.getByText('Reachable')).toHaveCount(workers.length, { timeout: 30_000 });
  // Het overzicht zette het doel per member, en daarna terug.
  for (const worker of workers) expect(posts).toContain(worker.id);
  await expect(page.getByRole('row', { name: /MessagesDemo/ }).getByRole('cell')).toHaveCount(
    workers.length,
  );

  // Wisselen naar het tweede member: Adapter Status laadt met data van dat member.
  await page.getByRole('link', { name: 'Open Adapter Status' }).nth(1).click();
  await expect(page).toHaveURL(/#\/status\?member=frank-cluster-frank-2/);
  await expect(page.getByRole('heading', { name: 'Adapter Status', level: 1 })).toBeVisible();
  await expect(page.getByTestId('instance-badge')).toContainText('frank-cluster-frank-2');
  const second = workers.find((w) => w.address.startsWith('frank-cluster-frank-2'))!;
  await expect
    .poll(async () => {
      const list = await (await page.request.get('/iaf/api/cluster/members?type=worker')).json();
      return list.find((m: { selectedMember: boolean }) => m.selectedMember)?.id;
    })
    .toBe(second.id);
});
