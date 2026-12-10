import { expect, test } from '@playwright/test';

const path = '/iaf/gui/';

test('Frank itself issues a login challenge for the HTML and API', async ({ request }) => {
  const html = await request.get(path);
  expect(html.status()).toBe(401);
  expect(html.headers()['www-authenticate']).toMatch(/basic/i);
  const info = await request.get('/iaf/api/server/info');
  expect(info.status()).toBe(401);
});

test.describe('signed-in Observer', () => {
  test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

  test('opens the real 10.3.0 shell, maintains a direct route, and logs out', async ({ page }) => {
    await page.goto(path + '#/status?configuration=TX&adapter=Demo');
    await expect(page.getByRole('heading', { name: 'Status' })).toBeVisible();
    await expect(page.getByText('FrankConsoleIssue4', { exact: true })).toBeVisible();
    await expect(page.getByText('LOC', { exact: true })).toBeVisible();
    await expect(page.getByText('10.3.0', { exact: true })).toBeVisible();
    await expect(page.getByText('Demo', { exact: true })).toBeVisible();

    const roles = await page.request.get('/iaf/api/securityitems');
    const security = await roles.json();
    expect(security.securityRoles.filter((role: { allowed: boolean }) => role.allowed)).toEqual([
      { name: 'IbisObserver', allowed: true },
    ]);
    await page.getByRole('link', { name: 'Logging' }).click();
    await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
    const logout = page.waitForResponse((response) => response.url().endsWith('/iaf/api/logout'));
    await page.getByRole('link', { name: 'Afmelden' }).click();
    expect((await logout).status()).toBe(401);
    await expect(page.getByRole('heading', { name: 'Aanmelden bij Frank!Console' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Afmelden' })).toHaveCount(0);
  });
});

test.describe('signed-in Administrator', () => {
  test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

  test('reads the real Administrator role and opens the configuration destination', async ({
    page,
  }) => {
    await page.goto(path + '#/configurations');
    await expect(page.getByRole('heading', { name: 'Configuraties' })).toBeVisible();
    const roles = await page.request.get('/iaf/api/securityitems');
    expect(roles.ok()).toBeTruthy();
    const security = await roles.json();
    expect(security.securityRoles.filter((role: { allowed: boolean }) => role.allowed)).toEqual([
      { name: 'IbisAdmin', allowed: true },
    ]);
  });
});
