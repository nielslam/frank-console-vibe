import { expect, test } from '@playwright/test';
import { configurationZip } from './zip';
import { chooseOption, pick, setChecked } from './ff';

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
    await expect(page.getByRole('heading', { name: 'Adapter Status' })).toBeVisible();
    await expect(
      page
        .getByRole('complementary', { name: 'Primary navigation' })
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
    await page
      .getByRole('navigation', { name: 'Main menu' })
      .getByRole('link', { name: 'Logging' })
      .click();
    await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
    const logout = page.waitForResponse((response) => response.url().endsWith('/iaf/api/logout'));
    await page.getByRole('link', { name: 'Sign out' }).click();
    expect((await logout).status()).toBe(401);
    await expect(page.getByRole('heading', { name: 'Sign in to Frank!Console' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(0);
  });
});

test.describe('signed-in Administrator', () => {
  test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

  test('reads the real Administrator role and opens the configuration destination', async ({
    page,
  }) => {
    await page.goto(path + '#/configurations/manage');
    await expect(
      page.getByRole('heading', { name: 'Manage Configurations', level: 1 }),
    ).toBeVisible();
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
      const sent = page.waitForResponse(
        (r) => r.url().endsWith(endpoint) && r.request().method() === 'PUT',
      );
      const label = action === 'start' ? 'Start receiver' : 'Stop receiver';
      await page.getByRole('button', { name: label }).click();
      const dialog = page.getByRole('dialog', {
        name: `${action === 'start' ? 'Start' : 'Stop'} receiver?`,
      });
      await expect(dialog).toContainText('PaymentReceiver');
      await expect(dialog).toContainText('PaymentEcho');
      await expect(dialog).toContainText('PaymentsDemo');
      await expect(dialog.getByTestId('impact')).toContainText('Receiver PaymentReceiver');
      await dialog.getByRole('button', { name: label }).click();
      expect((await sent).status()).toBe(202);
    };

    if ((await state()) === 'started') {
      await change('stop');
      await expect.poll(state).toBe('stopped');
      await expect(page.getByRole('button', { name: 'Start receiver' })).toBeEnabled();
    }
    await page.getByRole('button', { name: 'Start receiver' }).click();
    await page
      .getByRole('dialog', { name: 'Start receiver?' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    expect(await state()).toBe('stopped');
    await change('start');
    await expect.poll(state).toBe('started');
    await expect(page.getByRole('button', { name: 'Stop receiver' })).toBeEnabled();
    await change('stop');
    await expect.poll(state).toBe('stopped');

    await page.getByRole('link', { name: 'Statistics of PaymentEcho' }).click();
    await expect(page).toHaveURL(/#\/PaymentsDemo\/adapter\/PaymentEcho\/statistics/);
    await expect(page.getByRole('heading', { name: 'Processing statistics' })).toBeAttached();
    await expect(page.getByText('No messages processed yet.').first()).toBeVisible();
    await page.getByRole('link', { name: 'Back to Adapter Status' }).click();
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
        name: /Start adapter|Stop adapter|Start receiver|Stop receiver/,
      }),
    ).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Statistics of PaymentEcho' })).toBeVisible();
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
      ['stop', 'Stop adapter', 'stopped'],
      ['start', 'Start adapter', 'started'],
    ]) {
      const sent = page.waitForResponse(
        (r) => r.url().endsWith(endpoint) && r.request().method() === 'PUT',
      );
      await page.getByRole('button', { name: label, exact: true }).click();
      const confirmation = page.getByRole('dialog', { name: `${label}?` });
      await expect(confirmation).toContainText('PaymentEcho');
      await expect(confirmation).toContainText('PaymentsDemo');
      await expect(confirmation.getByTestId('impact')).toContainText(/receiver/);
      await confirmation.getByRole('button', { name: label, exact: true }).click();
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
    await page.getByRole('link', { name: /^Error store of InvoiceQueue/ }).click();
    await expect(page.getByRole('heading', { name: 'Error store', level: 1 })).toBeVisible();
    await page.getByText('Filters', { exact: true }).click();
    await page.getByRole('searchbox', { name: 'Comment' }).fill('INV-LARGE');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page).toHaveURL(/comment=INV-LARGE/);
    await expect(page.getByText(/1–1 of 1/)).toBeVisible();
    await page.getByRole('link', { name: /^View message / }).click();
    await expect(page.getByText(/Showing the first 20,000 of 302,072\s+characters/)).toBeVisible();
    await expect(page.getByText('XML', { exact: true })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download full message' }).click();
    expect((await download).suggestedFilename()).toMatch(/^msg-\d+\.xml$/);
    await page.getByRole('link', { name: 'Back to error store' }).click();
    await expect(page).toHaveURL(/stores\/Error\?comment=INV-LARGE$/);
    await expect(page.getByRole('searchbox', { name: 'Comment' })).toHaveValue('INV-LARGE');
  });

  test('confirms a resend; Frank reports the failing synthetic pipe and keeps the message', async ({
    page,
  }) => {
    await page.goto(
      path +
        '#/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error?comment=INV-A',
    );
    const before = await errorCount(page);
    await page.getByRole('link', { name: /^View message / }).click();
    await page.getByRole('button', { name: 'Resend' }).click();
    const dialog = page.getByRole('dialog', { name: 'Resend message' });
    await expect(dialog.getByText('InvoiceProcessor', { exact: true })).toBeVisible();
    await expect(dialog.getByText('InvoiceQueue', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/full processing/)).toBeVisible();
    const sent = page.waitForResponse((r) => r.request().method() === 'PUT');
    await dialog.getByRole('button', { name: 'Resend' }).click();
    // De synthetische pipe faalt altijd: Frank verwerkt synchroon en meldt de fout.
    expect((await sent).status()).toBe(500);
    await expect(page.getByText(/unable to retry message/)).toBeVisible();
    expect(await errorCount(page)).toBe(before);
  });
});

test.describe('group by error in the synthetic error store', () => {
  test.use({ httpCredentials: { username: 'parity-dataadmin', password: 'local-dataadmin-only' } });

  test('groups the quoted invoices into one reason and confirms with count and instance', async ({
    page,
  }) => {
    const total = await errorCount(page);
    await page.goto(
      path +
        '#/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error?groupBy=error',
    );
    await expect(page.getByTestId('group-basis')).toContainText(
      `based on ${total} loaded messages (all ${total} for these filters)`,
    );
    // De payload in de comment wordt <xml>: INV-A, INV-B en INV-LARGE vallen samen.
    const show = page.getByRole('button', {
      name: /^Show \d+ messages: Pipe \[RejectInvoice\] <xml>$/,
    });
    await show.click();
    await expect(page).toHaveURL(/groupBy=error&group=[0-9a-f]{8}$/);
    expect(page.url()).not.toContain('INV');
    await page.getByRole('button', { name: 'Resend group' }).click();
    const dialog = page.getByRole('dialog', { name: /^Resend \d+ messages in group$/ });
    await expect(dialog.getByText('Instance', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Pipe [RejectInvoice] <xml>', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/loaded messages/)).toBeVisible();
    // Alleen bevestiging controleren; de gedeelde demodata blijft ongemoeid.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(await errorCount(page)).toBe(total);
  });
});

test.describe('synthetic message stores as Observer', () => {
  test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

  test('sees counts but no store links, and the direct route and API are refused', async ({
    page,
  }) => {
    await page.goto(path + '#/status?configuration=MessagesDemo&adapter=InvoiceProcessor');
    await expect(page.getByText(/Error store \(\d+\)/).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Error store/ })).toHaveCount(0);
    await page.goto(
      path + '#/MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue/stores/Error',
    );
    await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
    const api = await page.request.get(errorStore);
    expect(api.ok()).toBeFalsy();
    expect(await api.text()).toMatch(/Access Denied/i);
  });
});

/* Configuratiebeheer (#8): ParityUpload is een synthetische databaseconfiguratie. */
const DB_CONFIG = 'ParityUpload';
const admin = { username: 'parity-admin', password: 'local-admin-only' };

test.describe('configuration management', () => {
  test.beforeAll(async ({ playwright }, info) => {
    // Seed: zonder databaseconfiguratie upload en laad een eerste versie (de H2-database is vluchtig).
    const api = await playwright.request.newContext({
      baseURL: info.project.use.baseURL,
      httpCredentials: admin,
    });
    const loaded = async () =>
      (
        (await (await api.get('/iaf/api/server/configurations')).json()) as Array<{
          name: string;
          type?: string;
          state?: string;
        }>
      ).find((row) => row.name === DB_CONFIG);
    if (!(await loaded())) {
      const upload = await api.post('/iaf/api/configurations', {
        multipart: {
          datasource: 'jdbc/frankconsoleissue4',
          multiple_configs: 'false',
          activate_config: 'true',
          automatic_reload: 'false',
          file: {
            name: 'ParityUpload.zip',
            mimeType: 'application/zip',
            buffer: configurationZip(DB_CONFIG, '1_seed'),
          },
        },
      });
      expect(upload.ok()).toBeTruthy();
      // Alleen deze configuratie laden; een volledige herlaadronde zou de seedjobs van MessagesDemo herhalen.
      const reload = await api.put('/iaf/api/configurations', {
        data: { action: 'reload', configurations: [DB_CONFIG] },
      });
      expect(reload.status()).toBe(202);
      await expect.poll(async () => (await loaded())?.state, { timeout: 60_000 }).toBe('STARTED');
    }
    await api.dispose();
  });

  test.describe('as Administrator', () => {
    test.use({ httpCredentials: admin });

    test('uploads a new version after checks and confirmation, compares it and deletes it again', async ({
      page,
    }) => {
      const version = `9_${Date.now()}`;
      const file = {
        name: `${DB_CONFIG}-${version}.zip`,
        mimeType: 'application/zip',
        buffer: configurationZip(DB_CONFIG, version, 'UploadEchoV2'),
      };
      await page.goto(path + '#/configurations/manage?q=parity');
      await expect(page.getByRole('link', { name: DB_CONFIG })).toBeVisible();
      await page.getByRole('link', { name: 'Upload Configuration' }).click();
      await expect(page.getByRole('combobox', { name: /Datasource$/ })).toContainText(
        'jdbc/frankconsoleissue4',
      );

      // Bestand zonder BuildInfo: concreet geweigerd vóór verzenden.
      await page.locator('ff-file-drop-area input[type=file]').setInputFiles({
        name: 'without-buildinfo.zip',
        mimeType: 'application/zip',
        buffer: configurationZip(DB_CONFIG, 'x').subarray(0, 10),
      });
      await expect(page.getByRole('alert')).toContainText('not a valid zip archive');

      await setChecked(page.getByRole('checkbox', { name: /^Active version/ }), false);
      await page.locator('ff-file-drop-area input[type=file]').setInputFiles(file);
      await expect(page.getByText(`${DB_CONFIG} ${version}`)).toBeVisible();
      await page.getByRole('button', { name: 'Check and upload' }).click();
      const dialog = page.getByRole('dialog', { name: 'Upload configuration?' });
      await expect(dialog).toContainText('The current active version stays unchanged');
      const sent = page.waitForResponse(
        (r) => r.url().endsWith('/iaf/api/configurations') && r.request().method() === 'POST',
      );
      await dialog.getByRole('button', { name: 'Upload' }).click();
      expect((await sent).status()).toBe(200);
      await expect(page.getByRole('heading', { name: 'Configuration saved' })).toBeVisible();

      // Hetzelfde bestand opnieuw: de bestaande versie wordt als conflict herkend.
      await page.getByRole('button', { name: 'Upload another file' }).click();
      await setChecked(page.getByRole('checkbox', { name: /^Active version/ }), false);
      await page.locator('ff-file-drop-area input[type=file]').setInputFiles(file);
      await expect(page.getByText('Version already exists')).toBeVisible();
      await page.getByRole('button', { name: 'Check and upload' }).click();
      await expect(page.getByRole('alert')).toContainText(
        `Version ${version} of ${DB_CONFIG} already exists`,
      );

      // Versies: vinden, vergelijken met de draaiende versie, en verwijderen na bevestiging.
      await page.goto(path + `#/configurations/manage/${DB_CONFIG}?q=${version}`);
      await expect(page.getByRole('row')).toHaveCount(2);
      await page.getByRole('button', { name: `Actions for version ${version}` }).click();
      await page.getByRole('menuitem', { name: 'Compare with running version' }).click();
      await expect(page).toHaveURL(new RegExp(`compare=.+,${version}`));
      await expect(
        page.locator('.diff__line--add').filter({ hasText: 'UploadEchoV2' }).first(),
      ).toBeVisible();

      await page.getByRole('button', { name: `Actions for version ${version}` }).click();
      await page.getByRole('menuitem', { name: 'Delete version' }).click();
      const remove = page.getByRole('dialog', { name: 'Delete version?' });
      await expect(remove).toContainText(version);
      const deleted = page.waitForResponse((r) => r.request().method() === 'DELETE');
      await remove.getByRole('button', { name: 'Delete' }).click();
      expect((await deleted).ok()).toBeTruthy();
      await expect
        .poll(async () =>
          (
            (await (
              await page.request.get(`/iaf/api/configurations/${DB_CONFIG}/versions`)
            ).json()) as Array<{
              version: string;
            }>
          ).some((row) => row.version === version),
        )
        .toBe(false);
    });

    test('reloads one configuration only after confirmation', async ({ page }) => {
      await page.goto(path + '#/configurations/manage');
      await page.getByRole('button', { name: 'Actions for PaymentsDemo' }).click();
      await page.getByRole('menuitem', { name: 'Reload' }).click();
      const dialog = page.getByRole('dialog', { name: 'Reload configuration?' });
      await expect(dialog).toContainText('PaymentsDemo');
      const sent = page.waitForResponse(
        (r) =>
          r.url().endsWith('/iaf/api/configurations/PaymentsDemo') &&
          r.request().method() === 'PUT',
      );
      await dialog.getByRole('button', { name: 'Reload' }).click();
      expect((await sent).status()).toBe(202);
      await expect(page.getByText(/accepted reloading “PaymentsDemo”/)).toBeVisible();
      const state = async () =>
        (
          (await (await page.request.get('/iaf/api/server/configurations')).json()) as Array<{
            name: string;
            state: string;
          }>
        ).find((row) => row.name === 'PaymentsDemo')?.state;
      await expect.poll(state, { timeout: 30_000 }).toBe('STARTED');
    });
  });

  test.describe('as Observer', () => {
    test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

    test('reads configurations, versions and XML, but upload and version changes are refused', async ({
      page,
    }) => {
      await page.goto(path + '#/configurations/manage');
      await expect(page.getByRole('link', { name: DB_CONFIG })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Upload Configuration' })).toHaveCount(0);
      await page.getByRole('link', { name: DB_CONFIG }).click();
      await expect(page.getByRole('heading', { name: `Versions of ${DB_CONFIG}` })).toBeVisible();
      await page
        .getByRole('button', { name: /^Actions for version / })
        .first()
        .click();
      await expect(page.getByRole('menuitem', { name: /Delete version/ })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await page.keyboard.press('Escape');

      await page.goto(path + '#/configurations?name=PaymentsDemo&adapter=PaymentEcho');
      await expect(page.getByText(/highlighted on line \d+/)).toBeVisible();

      await page.goto(path + '#/configurations/upload');
      await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
      const upload = await page.request.post('/iaf/api/configurations', {
        multipart: {
          datasource: '',
          multiple_configs: 'false',
          activate_config: 'false',
          automatic_reload: 'false',
          file: { name: 'x.zip', mimeType: 'application/zip', buffer: configurationZip('X', '1') },
        },
      });
      expect(upload.ok()).toBeFalsy();
      expect(await upload.text()).toMatch(/Access Denied/i);
      const versions = (await (
        await page.request.get(`/iaf/api/configurations/${DB_CONFIG}/versions`)
      ).json()) as Array<{ version: string }>;
      const remove = await page.request.delete(
        `/iaf/api/configurations/${DB_CONFIG}/versions/${encodeURIComponent(versions[0].version)}`,
      );
      expect(remove.ok()).toBeFalsy();
    });
  });
});

test.describe('logs, log settings and runtime information (#9)', () => {
  const LOGS = encodeURIComponent('/usr/local/tomcat/logs/parity');

  test.describe('as Observer', () => {
    test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

    test('finds and reads a synthetic log file and returns to the adapter', async ({ page }) => {
      await page.goto(path + '#/logging');
      await expect(page.getByRole('heading', { name: 'Logging', level: 1 })).toBeVisible();
      await page.getByRole('link', { name: 'parity', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`#/logging/${LOGS}$`));
      await page.getByRole('link', { name: 'parity-demo.log', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'parity-demo.log' })).toBeVisible();
      await expect(page.getByText(/10 of 10 lines/)).toBeVisible();
      await chooseOption(page, 'Level', 'ERROR only');
      await expect(page.getByText('4 of 4 matching lines (10 in total)')).toBeVisible();
      await expect(page.getByText('PipeRunException: synthetic failure')).toBeVisible();
      await page
        .getByRole('navigation', { name: 'Mentioned in these lines' })
        .getByRole('link', { name: /OrderProcessor/ })
        .click();
      await expect(page).toHaveURL(/#\/status\?configuration=MessagesDemo&adapter=OrderProcessor$/);
      await expect(page.getByRole('heading', { name: 'OrderProcessor' })).toBeVisible();

      const plain = await page.request.get(
        `/iaf/api/file-viewer?file=${LOGS}%2Fparity-demo.log&accept=text%2Fplain`,
      );
      expect(plain.headers()['content-type']).toMatch(/text\/plain/);
      const download = await page.request.get(
        `/iaf/api/file-viewer?file=${LOGS}%2Fparity-demo.log&accept=application%2Foctet-stream`,
      );
      expect(download.headers()['content-disposition']).toMatch(/attachment/);
    });

    test('flags a directory above log.viewer.maxitems and searches it on the server', async ({
      page,
    }) => {
      await page.goto(path + `#/logging/${LOGS}%2Frotated?q=29`);
      await expect(page.getByText('List truncated')).toBeVisible();
      await expect(
        page.getByText('This directory contains 30 items; Frank shows 25'),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Search “29” on the server' }).click();
      await expect(
        page.getByRole('link', { name: 'parity-rotated-29.log', exact: true }),
      ).toBeVisible();
      await expect(page.getByText('List truncated')).toBeHidden();
    });

    test('reads settings without edit controls; the server refuses changes', async ({ page }) => {
      await page.goto(path + '#/logging/settings');
      await expect(page.getByRole('combobox', { name: /Root log level$/ })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Reconfigure' })).toBeDisabled();
      await expect(page.getByRole('link', { name: 'Add Logger' })).toHaveCount(0);
      await expect(
        page
          .getByRole('cell', { name: 'org.frankframework.core' })
          .or(page.getByRole('rowheader', { name: 'org.frankframework.core' })),
      ).toBeVisible();
      const refused = await page.request.put('/iaf/api/server/logging/settings', {
        data: { logger: 'org.parity.observer', level: 'DEBUG' },
      });
      expect(refused.ok()).toBeFalsy();
    });

    test('shows masked properties as served and connections with links to status', async ({
      page,
    }) => {
      await page.goto(path + '#/environment-variables?configuration=PaymentsDemo&q=parity.secret');
      const row = page.getByRole('row', { name: /^parity\.secret\.password/ });
      await expect(row).toContainText('*****');
      await expect(page.getByText('synthetic-not-a-real-secret')).toHaveCount(0);
      await page.goto(path + '#/connections?domain=JDBC');
      await expect(page.getByRole('heading', { name: 'Connection Overview' })).toBeVisible();
      await expect(page.getByRole('cell', { name: 'Query-sender' })).toBeVisible();
    });
  });

  test.describe('as Administrator', () => {
    test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

    test('adds a logger, changes its level and removes it again by reconfiguring', async ({
      page,
    }) => {
      // Na een full reload in een eerdere test kan Frank even traag reageren.
      test.setTimeout(90_000);
      const logger = 'org.parity.live';
      await page.goto(path + '#/logging/settings/add');
      await expect(page.getByRole('heading', { name: 'Add Logger', level: 1 })).toBeVisible();
      await page.getByLabel('Logger name').fill(logger);
      await chooseOption(page, 'Level', 'DEBUG');
      await page.getByRole('button', { name: 'Add' }).click();
      const added = page.waitForResponse(
        (r) => r.url().endsWith('/server/logging/settings') && r.request().method() === 'POST',
        { timeout: 60_000 },
      );
      await page
        .getByRole('dialog', { name: 'Add Logger' })
        .getByRole('button', { name: 'Add' })
        .click();
      expect((await added).status()).toBeLessThan(300);
      await expect(page).toHaveURL(/#\/logging\/settings\?q=org\.parity\.live$/);
      const level = page.getByRole('combobox', { name: `Level of ${logger}` });
      await expect(level).toContainText('DEBUG');

      await chooseOption(page, `Level of ${logger}`, 'WARN');
      await page
        .getByRole('dialog', { name: 'Change log definition' })
        .getByRole('button', { name: 'Change level' })
        .click();
      await expect(page.getByText(`Logger ${logger} is now set to WARN.`)).toBeVisible();
      await expect(level).toContainText('WARN');

      await page.getByRole('button', { name: 'Reconfigure' }).click();
      await page
        .getByRole('dialog', { name: 'Reconfigure Log4j2' })
        .getByRole('button', { name: 'Reconfigure' })
        .click();
      await expect(page.getByText('Log definitions reloaded.')).toBeVisible();
      await expect(page.getByRole('combobox', { name: `Level of ${logger}` })).toHaveCount(0);
    });
  });
});

test.describe('scheduler, monitors and triggers (#10)', () => {
  // Gecontroleerde zones: Frank draait op Etc/UTC, de browser op Europe/Amsterdam.
  test.use({ timezoneId: 'Europe/Amsterdam' });
  const JOB = 'Parity live job';
  const MONITOR = 'Parity live monitor';
  const monitorApi = `/iaf/api/configurations/SchedulerDemo/monitors/${encodeURIComponent(MONITOR)}`;

  test.describe('as Observer', () => {
    test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

    test('reads jobs in server time without controls; the server refuses job actions', async ({
      page,
    }) => {
      await page.goto(path + '#/scheduler?group=SchedulerDemo');
      await expect(page.getByRole('heading', { name: 'Scheduler', level: 1 })).toBeVisible();
      await expect(page.getByTestId('server-zone')).toHaveText('Etc/UTC (UTC+00:00)');
      await expect(page.getByText(/Your browser is set to Europe\/Amsterdam/)).toBeVisible();
      const nightly = page.getByRole('row', { name: /Parity nightly ping/ });
      await expect(nightly).toContainText('cron 0 0 3 * * ?');
      // Volgende uitvoering om 03:00 servertijd, niet 04:00 browsertijd.
      await expect(nightly).toContainText(', 03:00:00');
      await expect(page.getByRole('button', { name: 'Pause scheduler' })).toBeDisabled();
      await expect(page.getByRole('link', { name: 'Add Job' })).toHaveCount(0);
      // Eerst in beeld: scrollen sluit een open actiemenu.
      await nightly.scrollIntoViewIfNeeded();
      await nightly.getByRole('button', { name: 'Actions for Parity nightly ping' }).click();
      await expect(page.getByRole('menuitem', { name: /Run now/ })).toBeDisabled();
      await page.keyboard.press('Escape');
      const refused = await page.request.put(
        '/iaf/api/schedules/SchedulerDemo/jobs/Parity%20hourly%20ping',
        { data: { action: 'pause' } },
      );
      expect(refused.ok()).toBeFalsy();
      await page.goto(path + '#/scheduler/new');
      await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
    });

    test('reads monitors and triggers; raise, edit and delete are unavailable and refused', async ({
      page,
    }) => {
      await page.goto(path + '#/monitors?configuration=SchedulerDemo');
      const card = page.getByRole('listitem').filter({ hasText: 'Parity pipe exception' });
      await expect(card).toContainText('Adapters: ScheduledPing');
      await expect(card).toContainText('3× in 600 s');
      await expect(card.getByRole('button', { name: 'Raise alarm' })).toBeDisabled();
      await expect(card.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
      await expect(card.getByRole('link', { name: /Add Trigger/ })).toHaveCount(0);
      const refused = await page.request.delete(
        '/iaf/api/configurations/SchedulerDemo/monitors/Parity%20pipe%20exception',
      );
      expect(refused.ok()).toBeFalsy();
    });
  });

  test.describe('as DataAdmin', () => {
    test.use({
      httpCredentials: { username: 'parity-dataadmin', password: 'local-dataadmin-only' },
    });

    test('may raise and edit monitors but not delete them (Admin or Tester only)', async ({
      page,
    }) => {
      await page.goto(path + '#/monitors?configuration=SchedulerDemo');
      const card = page.getByRole('listitem').filter({ hasText: 'Parity pipe exception' });
      await expect(card.getByRole('button', { name: 'Raise alarm' })).toBeEnabled();
      await expect(card.getByRole('button', { name: 'Edit' }).first()).toBeEnabled();
      await expect(card.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
      await expect(card.getByRole('button', { name: /Delete trigger .*/ })).toBeDisabled();
    });
  });

  test.describe('as Administrator', () => {
    test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

    test('creates, pauses, resumes, edits and deletes a database job after confirmation', async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.request.delete(`/iaf/api/schedules/ParityLive/jobs/${encodeURIComponent(JOB)}`);
      try {
        await page.goto(path + '#/scheduler');
        await page.getByRole('link', { name: 'Add Job' }).click();
        await page.getByLabel('Name', { exact: true }).fill(JOB);
        await page.getByLabel('Job group', { exact: true }).fill('ParityLive');
        await chooseOption(page, 'Configuration', 'SchedulerDemo');
        await chooseOption(page, 'Adapter', 'ScheduledPing');
        await expect(page.getByRole('combobox', { name: /Listener$/ })).toContainText(
          'SchedulerDemoPing',
        );
        await page.getByLabel('Cron expression', { exact: true }).fill('0 30 5 * * ?');
        await page.getByLabel('Message', { exact: true }).fill('parity-live');
        await page.getByRole('button', { name: 'Add' }).click();
        const dialog = page.getByRole('dialog', { name: 'Add Job' });
        await expect(dialog).toContainText('cron 0 30 5 * * ? (Etc/UTC (UTC+00:00))');
        await dialog.getByRole('button', { name: 'Add' }).click();
        await expect(page).toHaveURL(/group=ParityLive/);
        const row = page.getByRole('row', { name: new RegExp(JOB) });
        await expect(row).toContainText('Database');
        await expect(row).toContainText(', 05:30:00');

        await row.getByRole('button', { name: `Actions for ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Pause' }).click();
        await page
          .getByRole('dialog', { name: 'Pause job' })
          .getByRole('button', { name: 'Pause' })
          .click();
        await expect(row).toContainText('Paused');
        await row.getByRole('button', { name: `Actions for ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Resume' }).click();
        await page
          .getByRole('dialog', { name: 'Resume job' })
          .getByRole('button', { name: 'Resume' })
          .click();
        await expect(row).toContainText('Active');

        await row.getByRole('button', { name: `Actions for ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Edit' }).click();
        await expect(page.getByLabel('Cron expression', { exact: true })).toHaveValue(
          '0 30 5 * * ?',
        );
        await page.getByLabel('Cron expression', { exact: true }).fill('0 45 6 * * ?');
        await page.getByRole('button', { name: 'Save' }).click();
        await page
          .getByRole('dialog', { name: 'Edit Job' })
          .getByRole('button', { name: 'Save' })
          .click();
        await expect(row).toContainText('cron 0 45 6 * * ?');

        await row.getByRole('button', { name: `Actions for ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Delete' }).click();
        await page
          .getByRole('dialog', { name: 'Delete job' })
          .getByRole('button', { name: 'Delete' })
          .click();
        await expect(page.getByText(`Job “${JOB}” (ParityLive) deleted.`)).toBeVisible();
        await expect(page.getByRole('row', { name: new RegExp(JOB) })).toHaveCount(0);
      } finally {
        await page.request.delete(`/iaf/api/schedules/ParityLive/jobs/${encodeURIComponent(JOB)}`);
      }
    });

    test('runs a configured job once and keeps its schedule', async ({ page }) => {
      await page.goto(path + '#/scheduler?group=SchedulerDemo&q=hourly');
      const row = page.getByRole('row', { name: /Parity hourly ping/ });
      await expect(row).toContainText('every 1 hour');
      await row.getByRole('button', { name: 'Actions for Parity hourly ping' }).click();
      await expect(page.getByRole('menuitem', { name: /Delete/ })).toBeDisabled();
      await page.getByRole('menuitem', { name: 'Run now' }).click();
      const run = page.waitForResponse((r) => r.request().method() === 'PUT');
      await page
        .getByRole('dialog', { name: 'Run job now' })
        .getByRole('button', { name: 'Run now' })
        .click();
      expect((await run).status()).toBe(202);
      await expect(
        page.getByText('Job “Parity hourly ping” (SchedulerDemo) started.'),
      ).toBeVisible();
      await expect(row).toContainText('every 1 hour');
    });

    test('adds a monitor and trigger, raises and clears the alarm and removes both', async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.request.delete(monitorApi);
      try {
        await page.goto(path + '#/monitors?configuration=SchedulerDemo');
        await page.getByRole('link', { name: 'Add Monitor' }).click();
        await page.getByLabel('Name', { exact: true }).fill(MONITOR);
        await page.getByRole('button', { name: 'Add' }).click();
        await page
          .getByRole('dialog', { name: 'Add Monitor' })
          .getByRole('button', { name: 'Add' })
          .click();
        const card = page.locator('.monitor-card').filter({ hasText: MONITOR });
        await expect(card).toContainText('This monitor has no triggers.');

        await card.getByRole('link', { name: `Add trigger to ${MONITOR}` }).click();
        await pick(page.getByRole('checkbox', { name: 'Receiver Shutdown' }));
        await pick(page.getByRole('radio', { name: 'By source' }));
        await pick(page.getByRole('checkbox', { name: 'ScheduledPing / ScheduledPingReceiver' }));
        await page.getByRole('button', { name: 'Add' }).click();
        await page
          .getByRole('dialog', { name: 'Add Trigger' })
          .getByRole('button', { name: 'Add' })
          .click();
        await expect(card).toContainText('Sources: ScheduledPing / ScheduledPingReceiver');

        await card.getByRole('button', { name: 'Raise alarm' }).click();
        await page
          .getByRole('dialog', { name: 'Raise alarm' })
          .getByRole('button', { name: 'Raise alarm' })
          .click();
        await expect(card).toContainText('Alarm · WARNING');
        await expect(card.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
        await card.getByRole('button', { name: 'Clear alarm' }).click();
        await page
          .getByRole('dialog', { name: 'Clear alarm' })
          .getByRole('button', { name: 'Clear alarm' })
          .click();
        await expect(card).toContainText('No alarm');

        await card.getByRole('button', { name: /Delete trigger .*/ }).click();
        await page
          .getByRole('dialog', { name: 'Delete trigger' })
          .getByRole('button', { name: 'Delete' })
          .click();
        await expect(card).toContainText('This monitor has no triggers.');
        await card.getByRole('button', { name: 'Delete', exact: true }).click();
        await page
          .getByRole('dialog', { name: 'Delete monitor' })
          .getByRole('button', { name: 'Delete' })
          .click();
        await expect(page.getByText(`Monitor “${MONITOR}” deleted.`)).toBeVisible();
        await expect(page.getByRole('listitem').filter({ hasText: MONITOR })).toHaveCount(0);
      } finally {
        await page.request.delete(monitorApi);
      }
    });
  });
});

test.describe('testing section (#11)', () => {
  test.describe('as Tester', () => {
    test.use({ httpCredentials: { username: 'parity-tester', password: 'local-tester-only' } });

    test('runs the synthetic GreetingEcho pipeline with a session key and keeps the context', async ({
      page,
    }) => {
      await page.goto(path + '#/test-pipeline?configuration=TestingDemo&adapter=GreetingEcho');
      await expect(page.getByRole('combobox', { name: /Adapter$/ })).toContainText('GreetingEcho');
      await page.getByLabel('Text', { exact: true }).fill('<person><name>Ada</name></person>');
      await page.getByRole('button', { name: 'Add session key' }).click();
      await page.getByLabel('Name 1').fill('kanaal');
      await page.getByLabel('Value 1').fill('console');
      await page.getByRole('button', { name: 'Run…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Run pipeline' });
      await expect(dialog).toContainText('FrankConsoleIssue4 · LOC');
      const response = page.waitForResponse((r) => r.url().endsWith('/iaf/api/test-pipeline'));
      await dialog.getByRole('button', { name: 'Run' }).click();
      expect((await response).status()).toBe(200);
      await expect(page.getByText('Succeeded')).toBeVisible();
      await expect(page.getByLabel('Pipeline output')).toHaveText(
        '<greeting kanaal="console">Hallo Ada</greeting>',
      );
      await expect(page.getByRole('link', { name: 'Adapter in Adapter Status' })).toHaveAttribute(
        'href',
        /configuration=TestingDemo&adapter=GreetingEcho/,
      );
    });

    test('shows the ERROR outcome of the rejecting adapter', async ({ page }) => {
      await page.goto(path + '#/test-pipeline?configuration=TestingDemo&adapter=RejectingCheck');
      await page.getByLabel('Text', { exact: true }).fill('<x/>');
      await page.getByRole('button', { name: 'Run…' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Run' }).click();
      await expect(page.getByText('Failed')).toBeVisible();
      await expect(page.getByLabel('Pipeline output')).toContainText('Reject');
    });

    test('calls the synthetic web service listener', async ({ page }) => {
      await page.goto(path + '#/test-service-listener?service=urn:testingdemo:greeting');
      await expect(page.getByRole('combobox', { name: /Service$/ })).toContainText(
        'urn:testingdemo:greeting',
      );
      await page.getByLabel('Text', { exact: true }).fill('<person><name>Bo</name></person>');
      await page.getByRole('button', { name: 'Call…' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Call' }).click();
      await expect(page.getByLabel('Service response')).toHaveText(
        '<greeting kanaal="standaard">Hallo Bo</greeting>',
      );
    });

    test('frames Larva and runs the synthetic scenario inside the servlet', async ({ page }) => {
      await page.goto(path + '#/testing/larva');
      const larva = page.frameLocator('iframe');
      await expect(larva.locator('select[name="execute"]')).toBeVisible();
      await larva.locator('select[name="execute"]').selectOption({ label: '/TestingDemo/' });
      await larva.locator('#submit').click();
      await expect(larva.getByText('All scenarios passed')).toBeVisible({ timeout: 20_000 });
    });
  });

  test.describe('as Observer', () => {
    test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

    test('sees the section, may not open Test a PipeLine and only views service listeners', async ({
      page,
    }) => {
      await page.goto(path + '#/testing');
      const embedded = page.getByRole('region', { name: 'Embedded via the existing servlet' });
      await expect(embedded.getByRole('listitem').nth(1)).toContainText('Available');
      await expect(embedded.getByRole('listitem').nth(2)).toContainText(
        'Disabled on this instance',
      );
      await expect(
        page
          .getByRole('region', { name: 'Redesigned in the console' })
          .getByRole('listitem')
          .first(),
      ).toContainText('No access for your role');
      await page.goto(path + '#/test-pipeline');
      await expect(page.getByText('No access').first()).toBeVisible();
      await page.goto(path + '#/test-service-listener');
      await expect(page.getByRole('button', { name: 'Call…' })).toBeDisabled();
      // De server blijft beslissen: ook buiten de UI om weigert Frank de aanroep.
      const denied = await page.request.post('/iaf/api/test-servicelistener', {
        multipart: {
          service: 'urn:testingdemo:greeting',
          message: { name: 'message', mimeType: 'text/plain', buffer: Buffer.from('<x/>') },
        },
      });
      expect([403, 500]).toContain(denied.status());
    });

    test('opens Ladybug filtered on this instance', async ({ page }) => {
      await page.goto(path + '#/testing/ladybug');
      await expect(page.locator('iframe')).toHaveAttribute(
        'src',
        '/iaf/ladybug/?filter-application=FrankConsoleIssue4',
      );
    });
  });

  test.describe('as Administrator', () => {
    test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

    test('does not find Test a PipeLine: Frank reserves it for IbisTester', async ({ page }) => {
      await page.goto(path + '#/status');
      await page.keyboard.press('ControlOrMeta+k');
      await page.keyboard.type('Test a PipeLine');
      await expect(page.getByRole('option')).toHaveCount(0);
    });
  });
});

test.describe('advanced tools (#12)', () => {
  test.describe('as Observer', () => {
    test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

    test('sees the hub, reads summaries and security items, but may not query', async ({
      page,
    }) => {
      await page.goto(path + '#/advanced');
      const database = page.getByRole('region', { name: 'Database' });
      await expect(database.getByRole('listitem').first()).toContainText('No access for your role');
      await expect(
        page.getByRole('region', { name: 'Diagnostics and version' }).getByRole('link', {
          name: 'Frank!Doc',
        }),
      ).toBeVisible();

      await page.goto(path + '#/ibisstore-summary?datasource=jdbc/frankconsoleissue4');
      await expect(
        page.getByRole('heading', { name: 'Summary · jdbc/frankconsoleissue4' }),
      ).toBeVisible();
      await expect(page.getByRole('rowheader', { name: 'invoices' })).toBeVisible();

      await page.goto(path + '#/security-items');
      await expect(page.getByText('IbisObserver · your role')).toBeVisible();
      await expect(page.getByRole('rowheader', { name: 'jdbc/frankconsoleissue4' })).toBeVisible();

      await page.goto(path + '#/webservices');
      await expect(page.getByRole('rowheader', { name: '/advanced/ping' })).toBeVisible();

      await page.goto(path + '#/jms/browse-queue');
      await expect(page.getByText('no JMS connection factories')).toBeVisible();

      await page.goto(path + '#/jdbc/execute-query');
      await expect(page.getByText('No access').first()).toBeVisible();
      await page.goto(path + '#/jdbc/browse-tables');
      await expect(page.getByText('No access').first()).toBeVisible();
      // De server blijft beslissen, ook buiten de UI om.
      const denied = await page.request.post('/iaf/api/jdbc/query', {
        data: {
          datasource: 'jdbc/frankconsoleissue4',
          query: 'select 1',
          queryType: 'AUTO',
          resultType: 'csv',
        },
      });
      expect([403, 500]).toContain(denied.status());
    });

    test('opens a custom view by name and echoes a WebSocket test message', async ({ page }) => {
      await page.goto(path + '#/customView/Frank!Doc');
      await expect(page.locator('iframe')).toHaveAttribute('src', '/iaf/frankdoc/');
      await page.goto(path + '#/websocket-test');
      await page.getByRole('button', { name: 'Connect' }).click();
      await expect(page.getByText('Connected', { exact: true })).toBeVisible();
      await page.getByLabel('Test message').fill('parity-ping');
      await page.getByRole('button', { name: 'Send' }).click();
      await expect(page.getByRole('log')).toContainText('Received on /event/test');
      await expect(page.getByRole('log')).toContainText('parity-ping');
    });
  });

  test.describe('as Tester', () => {
    test.use({ httpCredentials: { username: 'parity-tester', password: 'local-tester-only' } });

    test('runs a read query directly and a mutation on an isolated table after confirming', async ({
      page,
    }) => {
      await page.goto(path + '#/jdbc/execute-query');
      await expect(page.getByRole('combobox', { name: /Datasource$/ })).toContainText(
        'jdbc/frankconsoleissue4',
      );
      await chooseOption(page, 'Result format', 'json');
      await page.getByLabel('Query', { exact: true }).fill('select count(*) as N from IBISSTORE');
      await page.getByRole('button', { name: 'Run', exact: true }).click();
      await expect(page.getByRole('columnheader', { name: 'N' })).toBeVisible();

      await page
        .getByLabel('Query', { exact: true })
        .fill('create table if not exists CONSOLE_PARITY_TMP (ID INT)');
      await page.getByRole('button', { name: 'Run…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Execute Query' });
      await expect(dialog).toContainText('FrankConsoleIssue4 · LOC');
      await dialog.getByRole('button', { name: 'Execute Query' }).click();
      await expect(page.getByRole('heading', { name: 'Result' })).toBeVisible();

      await page.goto(
        path + '#/jdbc/browse-tables?datasource=jdbc/frankconsoleissue4&table=CONSOLE_PARITY_TMP',
      );
      await expect(page.getByRole('heading', { name: '0 rows' })).toBeVisible();
    });
  });

  test.describe('as Administrator', () => {
    test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

    test('browses IBISSTORE and generates Liquibase SQL without running it', async ({ page }) => {
      await page.goto(
        path + '#/jdbc/browse-tables?datasource=jdbc/frankconsoleissue4&table=IBISSTORE&maxRow=3',
      );
      await expect(page.getByRole('heading', { name: '3 rows' })).toBeVisible();
      await page.goto(path + '#/liquibase');
      await expect(page.getByRole('combobox', { name: /Configuration$/ })).toContainText(
        'IAF_Util',
      );
      await page
        .locator('ff-file-drop-area input[type=file]')
        .setInputFiles('test/liquibase/IAF_DatabaseChangelog.xml');
      await page.getByRole('button', { name: 'Generate SQL' }).click();
      await expect(page.getByRole('region', { name: 'Generated SQL' })).toContainText(
        'CONSOLE_PARITY_DEMO',
        { timeout: 20_000 },
      );
      // Genereren voert de changelog niet uit: de tabel bestaat niet.
      await page.goto(
        path + '#/jdbc/browse-tables?datasource=jdbc/frankconsoleissue4&table=CONSOLE_PARITY_DEMO',
      );
      await expect(page.getByRole('alert')).toBeVisible();
    });
  });
});

test.describe('statistics and charts against the real 10.3.0 data', () => {
  test.use({ httpCredentials: { username: 'parity-observer', password: 'local-observer-only' } });

  test('status header, adapter charts and the cross-adapter overview', async ({ page }) => {
    await page.goto(path + '#/status');
    const summary = page.getByRole('region', { name: 'Summary' });
    await expect(summary.getByText('Messages processed')).toBeVisible();
    await expect(summary.getByRole('figure', { name: /Adapter states/ })).toBeVisible();
    await page.goto(path + '#/MessagesDemo/adapter/InvoiceProcessor/statistics');
    const hourly = page.getByRole('figure', { name: /Received per hour of the day/ });
    await expect(hourly).toContainText('since start (UTC)');
    await hourly.getByRole('button', { name: 'Show as table' }).click();
    await expect(hourly.getByRole('row')).toHaveCount(25);
    await expect(page.getByRole('figure', { name: /Duration per pipe/ })).toContainText(
      'RejectInvoice',
    );
    await page.goto(path + '#/statistics?sort=errors');
    await expect(page.getByRole('table').getByRole('row').nth(1)).toContainText('InvoiceProcessor');
  });
});
