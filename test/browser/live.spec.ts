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
    await expect(page.getByRole('heading', { name: 'Adapterstatus' })).toBeVisible();
    await expect(
      page
        .getByRole('complementary', { name: 'Primaire navigatie' })
        .getByText('FrankConsoleIssue4', { exact: true }),
    ).toBeVisible();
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

test.describe('synthetic adapter lifecycle', () => {
  test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

  test('confirms receiver start and stop, reads back the actual state, and opens the statistics route', async ({
    page,
  }) => {
    await page.goto(path + '#/status?configuration=PaymentsDemo&adapter=PaymentEcho');
    await expect(page.getByRole('heading', { name: 'PaymentEcho' })).toBeVisible();
    await expect(page.getByText('PaymentReceiver', { exact: true })).toBeVisible();
    const endpoint =
      '/iaf/api/configurations/PaymentsDemo/adapters/PaymentEcho/receivers/PaymentReceiver';
    const state = async () => {
      const data = await (await page.request.get('/iaf/api/adapters?expanded=all')).json();
      return data['PaymentsDemo/PaymentEcho'].receivers[0].state;
    };
    const change = async (action: 'start' | 'stop') => {
      const dialog = page.waitForEvent('dialog').then(async (dialog) => {
        expect(dialog.message()).toContain('PaymentReceiver');
        expect(dialog.message()).toContain('PaymentEcho');
        expect(dialog.message()).toContain('PaymentsDemo');
        await dialog.accept();
      });
      const sent = page.waitForResponse(
        (r) => r.url().endsWith(endpoint) && r.request().method() === 'PUT',
      );
      await page
        .getByRole('button', { name: action === 'start' ? 'Receiver starten' : 'Receiver stoppen' })
        .click();
      await dialog;
      expect((await sent).status()).toBe(202);
    };

    if ((await state()) === 'started') {
      await change('stop');
      await expect.poll(state).toBe('stopped');
      await expect(page.getByRole('button', { name: 'Receiver starten' })).toBeEnabled();
    }
    const cancel = page.waitForEvent('dialog').then((dialog) => dialog.dismiss());
    await page.getByRole('button', { name: 'Receiver starten' }).click();
    await cancel;
    expect(await state()).toBe('stopped');
    await change('start');
    await expect.poll(state).toBe('started');
    await expect(page.getByRole('button', { name: 'Receiver stoppen' })).toBeEnabled();
    await change('stop');
    await expect.poll(state).toBe('stopped');

    await page.getByRole('link', { name: 'Statistieken' }).click();
    await expect(page).toHaveURL(/#\/PaymentsDemo\/adapter\/PaymentEcho\/statistics/);
    await expect(page.getByRole('heading', { name: 'Verwerkingsstatistieken' })).toBeVisible();
    await expect(page.getByText('Er zijn nog geen verwerkingsmetingen.')).toBeVisible();
    await page.getByRole('link', { name: 'Terug naar adapterstatus' }).click();
    await expect(page.getByText('PaymentReceiver', { exact: true })).toBeVisible();
  });
});

test.describe('synthetic adapter as Observer', () => {
  test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

  test('shows the receiver and permits statistics while hiding both lifecycle controls', async ({
    page,
  }) => {
    await page.goto(path + '#/status?configuration=PaymentsDemo&adapter=PaymentEcho');
    await expect(page.getByText('PaymentReceiver', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: /Adapter starten|Adapter stoppen|Receiver starten|Receiver stoppen/,
      }),
    ).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Statistieken' })).toBeVisible();
  });
});

test.describe('synthetic adapter actions', () => {
  test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

  test('stops and restarts only the selected synthetic adapter after confirmation', async ({
    page,
  }) => {
    await page.goto(path + '#/status?configuration=PaymentsDemo&adapter=PaymentEcho');
    const endpoint = '/iaf/api/configurations/PaymentsDemo/adapters/PaymentEcho';
    const state = async () => {
      const response = await page.request.get('/iaf/api/adapters?expanded=all');
      return (await response.json())['PaymentsDemo/PaymentEcho'].state;
    };

    for (const [action, label, expected] of [
      ['stop', 'Adapter stoppen', 'stopped'],
      ['start', 'Adapter starten', 'started'],
    ]) {
      const confirmation = page.waitForEvent('dialog').then(async (dialog) => {
        expect(dialog.message()).toContain('PaymentEcho');
        expect(dialog.message()).toContain('PaymentsDemo');
        await dialog.accept();
      });
      const sent = page.waitForResponse(
        (r) => r.url().endsWith(endpoint) && r.request().method() === 'PUT',
      );
      await page.getByRole('button', { name: label, exact: true }).click();
      await confirmation;
      const response = await sent;
      expect(response.status()).toBe(202);
      expect(response.request().postDataJSON()).toEqual({ action });
      await expect.poll(state).toBe(expected);
    }
  });
});
