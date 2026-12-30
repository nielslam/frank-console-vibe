import { expect, test } from '@playwright/test';
import { a11yViolations, focusWithoutIndicator } from './a11y';
import { parityRoutes, roles } from './parity-routes';

// Browserscenario's (#13) tegen de live 10.3.0-instantie: toegankelijkheid per route in licht en
// donker, toetsenbordfocus, 390px zonder horizontaal scrollen en foutafhandeling.
const hubs = ['advanced', 'testing', 'statistics'];
const hashes = [...parityRoutes.map((route) => route.hash), ...hubs];

async function open(page: import('@playwright/test').Page, hash: string) {
  await page.evaluate((h) => (location.hash = '#/' + h), hash);
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.waitForTimeout(600);
  // Lazy routes: de h1 hierboven kan nog van de vorige pagina zijn; wacht tot de nieuwe er staat.
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.waitForTimeout(400);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`accessibility in ${scheme} mode`, () => {
    test.use({ httpCredentials: roles.tester, colorScheme: scheme });
    test.setTimeout(240_000);

    test('every route passes the automated WCAG 2.2 AA checks', async ({ page }) => {
      await page.goto('/iaf/gui/#/status');
      await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
      const found: string[] = [];
      for (const hash of hashes) {
        await open(page, hash);
        for (const problem of await a11yViolations(page)) found.push(`${hash}: ${problem}`);
      }
      expect(found).toEqual([]);
    });
  });
}

test.describe('keyboard and phone width', () => {
  test.use({ httpCredentials: roles.admin });
  test.setTimeout(240_000);

  test('focus is always visible while tabbing through the main screens', async ({ page }) => {
    await page.goto('/iaf/gui/#/status');
    await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
    const found: string[] = [];
    for (const hash of ['status', 'configurations/manage', 'logging', 'scheduler', 'advanced']) {
      await open(page, hash);
      for (const problem of await focusWithoutIndicator(page, 25))
        found.push(`${hash}: ${problem}`);
    }
    expect(found).toEqual([]);
  });

  test('no route scrolls horizontally at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/iaf/gui/#/status');
    await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
    const wide: string[] = [];
    for (const hash of hashes) {
      await open(page, hash);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflow > 1) wide.push(`${hash}: ${overflow}px`);
    }
    expect(wide).toEqual([]);
  });
});

test.describe('error handling against the live instance', () => {
  test.use({ httpCredentials: roles.observer });

  test('an unreachable backend shows a retry that recovers the same direct link', async ({
    page,
  }) => {
    await page.route('**/iaf/api/**', (route) => route.abort('connectionrefused'));
    await page.goto('/iaf/gui/#/scheduler?group=SchedulerDemo');
    await expect(page.getByRole('heading', { name: 'Connection lost' })).toBeVisible();
    await page.unroute('**/iaf/api/**');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Scheduler', level: 1 })).toBeVisible();
    expect(page.url()).toContain('#/scheduler?group=SchedulerDemo');
  });

  test('a server error on one screen stays on that screen with the reason', async ({ page }) => {
    await page.route('**/iaf/api/schedules', (route) =>
      route.fulfill({ status: 500, json: { error: 'Synthetische storing' } }),
    );
    await page.goto('/iaf/gui/#/scheduler');
    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(page.getByRole('navigation').first()).toBeVisible();
  });

  test('an unknown route says so and links back to Status', async ({ page }) => {
    await page.goto('/iaf/gui/#/does-not-exist');
    await expect(page.getByRole('link', { name: /status/i }).first()).toBeVisible();
  });
});
