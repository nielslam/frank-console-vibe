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

const errorStore =
  '/iaf/api/configurations/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error';
const errorCount = async (page: import('@playwright/test').Page) =>
  (await (await page.request.get(errorStore + '?max=100')).json()).recordsFiltered;

test.describe('synthetic message stores as DataAdmin', () => {
  test.use({ httpCredentials: { username: 'parity-dataadmin', password: 'local-dataadmin-only' } });

  test('walks from status to the error store, one message and back with filters', async ({
    page,
  }) => {
    await page.goto(path + '#/status?configuration=MessagesDemo&adapter=InvoiceProcessor');
    await page.getByRole('link', { name: /^Foutopslag van InvoiceQueue/ }).click();
    await expect(page.getByRole('heading', { name: 'Foutopslag', level: 1 })).toBeVisible();
    await page.getByText('Filters', { exact: true }).click();
    await page.getByRole('searchbox', { name: 'Opmerking' }).fill('INV-LARGE');
    await page.getByRole('button', { name: 'Filters toepassen' }).click();
    await expect(page).toHaveURL(/comment=INV-LARGE/);
    await expect(page.getByText(/1–1 van 1/)).toBeVisible();
    await page.getByRole('link', { name: /^Bericht .* bekijken$/ }).click();
    await expect(page.getByText(/Eerste 20\.000 van 302\.072 tekens getoond/)).toBeVisible();
    await expect(page.getByText('XML', { exact: true })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Volledig bericht downloaden' }).click();
    expect((await download).suggestedFilename()).toMatch(/^msg-\d+\.xml$/);
    await page.getByRole('link', { name: 'Terug naar foutopslag' }).click();
    await expect(page).toHaveURL(/stores\/Error\?comment=INV-LARGE$/);
    await expect(page.getByRole('searchbox', { name: 'Opmerking' })).toHaveValue('INV-LARGE');
  });

  test('confirms a resend; Frank reports the failing synthetic pipe and keeps the message', async ({
    page,
  }) => {
    await page.goto(
      path +
        '#/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error?comment=INV-A',
    );
    const before = await errorCount(page);
    await page.getByRole('link', { name: /^Bericht .* bekijken$/ }).click();
    await page.getByRole('button', { name: 'Opnieuw verwerken' }).click();
    const dialog = page.getByRole('dialog', { name: 'Bericht opnieuw verwerken' });
    await expect(dialog.getByText('InvoiceProcessor', { exact: true })).toBeVisible();
    await expect(dialog.getByText('InvoiceQueue', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/volledige verwerking/)).toBeVisible();
    const sent = page.waitForResponse((r) => r.request().method() === 'PUT');
    await dialog.getByRole('button', { name: 'Opnieuw verwerken' }).click();
    // De synthetische pipe faalt altijd: Frank verwerkt synchroon en meldt de fout.
    expect((await sent).status()).toBe(500);
    await expect(page.getByText(/unable to retry message/)).toBeVisible();
    expect(await errorCount(page)).toBe(before);
  });
});

test.describe('synthetic message stores as Observer', () => {
  test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

  test('sees counts but no store links, and the direct route and API are refused', async ({
    page,
  }) => {
    await page.goto(path + '#/status?configuration=MessagesDemo&adapter=InvoiceProcessor');
    await expect(page.getByText(/Foutopslag \(\d+\)/).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Foutopslag/ })).toHaveCount(0);
    await page.goto(
      path + '#/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error',
    );
    await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
    const api = await page.request.get(errorStore);
    expect(api.ok()).toBeFalsy();
    expect(await api.text()).toMatch(/Access Denied/i);
  });
});
