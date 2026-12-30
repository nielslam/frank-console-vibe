import { expect, Page, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { accessDeviations, parityRoutes, roles } from './parity-routes';

// Pariteitsmatrix (#13) tegen dezelfde Frank 10.3.0-instantie en testdata: de upstream-console
// draait via tools/serve.mjs op /iaf/gui-upstream/, de nieuwe op /iaf/gui/.
type Outcome = 'open' | 'geweigerd';

const pathOf = (hash: string) => decodeURIComponent(hash.replace(/^#?\/?/, '').split('?')[0]);

async function navigate(page: Page, hash: string) {
  await page.evaluate((h) => (location.hash = '#/' + h), hash);
}

async function upstream(page: Page, hash: string): Promise<Outcome> {
  await navigate(page, hash);
  // Upstream annuleert een geweigerde navigatie (routeguard) of stuurt door naar Status.
  await page.waitForTimeout(1500);
  const now = await page.evaluate(() => location.hash);
  return pathOf(now) === pathOf(hash) ? 'open' : 'geweigerd';
}

async function current(page: Page, hash: string): Promise<Outcome> {
  await navigate(page, hash);
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.waitForTimeout(700);
  expect(pathOf(await page.evaluate(() => location.hash))).toBe(pathOf(hash));
  const denied = page.getByRole('heading', { name: /^Geen toegang/ });
  return (await denied.count()) > 0 ? 'geweigerd' : 'open';
}

for (const [role, credentials] of Object.entries(roles)) {
  test.describe(`parity matrix as ${role}`, () => {
    test.use({ httpCredentials: credentials });
    test.setTimeout(240_000);

    test('every matrix route opens or is refused in both consoles alike', async ({ page }) => {
      await page.goto('/iaf/gui-upstream/#/status');
      await expect(page).toHaveTitle(/FrankConsoleIssue4/, { timeout: 30_000 });
      const before: Record<string, Outcome> = {};
      for (const route of parityRoutes) before[route.hash] = await upstream(page, route.hash);

      await page.goto('/iaf/gui/#/status');
      await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
      const rows = [];
      for (const route of parityRoutes) {
        const after = await current(page, route.hash);
        rows.push({
          role,
          row: route.row,
          hash: route.hash,
          upstream: before[route.hash],
          new: after,
        });
      }
      if (process.env.PARITY_OUT) {
        writeFileSync(
          `${process.env.PARITY_OUT}/parity-${role}.json`,
          JSON.stringify(rows, null, 1),
        );
      }
      const unexplained = rows
        .filter((r) => r.upstream !== r.new && !accessDeviations[`${role} ${r.hash}`])
        .map((r) => `${r.hash}: upstream ${r.upstream}, nieuw ${r.new}`);
      expect(unexplained).toEqual([]);
    });
  });
}
