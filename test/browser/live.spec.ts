import { expect, test } from '@playwright/test';
import { configurationZip } from './zip';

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
    await page
      .getByRole('navigation', { name: 'Hoofdmenu' })
      .getByRole('link', { name: 'Logging' })
      .click();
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
    await page.goto(path + '#/configurations/manage');
    await expect(page.getByRole('heading', { name: 'Configuraties', level: 1 })).toBeVisible();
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

    await page.getByRole('link', { name: 'Statistieken van PaymentEcho' }).click();
    await expect(page).toHaveURL(/#\/PaymentsDemo\/adapter\/PaymentEcho\/statistics/);
    await expect(page.getByRole('heading', { name: 'Verwerkingsstatistieken' })).toBeAttached();
    await expect(page.getByText('Nog geen berichten verwerkt.').first()).toBeVisible();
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
    await expect(page.getByRole('link', { name: 'Statistieken van PaymentEcho' })).toBeVisible();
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
      await page.getByRole('link', { name: 'Configuratie uploaden' }).click();
      await expect(page.getByLabel('Datasource')).toHaveValue('jdbc/frankconsoleissue4');

      // Bestand zonder BuildInfo: concreet geweigerd vóór verzenden.
      await page.getByLabel('kies een bestand').setInputFiles({
        name: 'zonder-buildinfo.zip',
        mimeType: 'application/zip',
        buffer: configurationZip(DB_CONFIG, 'x').subarray(0, 10),
      });
      await expect(page.getByRole('alert')).toContainText('geen geldig zip-archief');

      await page.getByRole('checkbox', { name: /^Startversie/ }).uncheck();
      await page.getByLabel('kies een bestand').setInputFiles(file);
      await expect(page.getByText(`${DB_CONFIG} ${version}`)).toBeVisible();
      await page.getByRole('button', { name: 'Controleren en uploaden' }).click();
      const dialog = page.getByRole('dialog', { name: 'Configuratie uploaden?' });
      await expect(dialog).toContainText('De huidige startversie blijft ongewijzigd');
      const sent = page.waitForResponse(
        (r) => r.url().endsWith('/iaf/api/configurations') && r.request().method() === 'POST',
      );
      await dialog.getByRole('button', { name: 'Uploaden' }).click();
      expect((await sent).status()).toBe(200);
      await expect(page.getByRole('heading', { name: 'Configuratie opgeslagen' })).toBeVisible();

      // Hetzelfde bestand opnieuw: de bestaande versie wordt als conflict herkend.
      await page.getByRole('button', { name: 'Nog een bestand uploaden' }).click();
      await page.getByRole('checkbox', { name: /^Startversie/ }).uncheck();
      await page.getByLabel('kies een bestand').setInputFiles(file);
      await expect(page.getByText('Versie bestaat al')).toBeVisible();
      await page.getByRole('button', { name: 'Controleren en uploaden' }).click();
      await expect(page.getByRole('alert')).toContainText(
        `Versie ${version} van ${DB_CONFIG} bestaat al`,
      );

      // Versies: vinden, vergelijken met de draaiende versie, en verwijderen na bevestiging.
      await page.goto(path + `#/configurations/manage/${DB_CONFIG}?q=${version}`);
      await expect(page.getByRole('row')).toHaveCount(2);
      await page.getByRole('button', { name: `Acties voor versie ${version}` }).click();
      await page.getByRole('menuitem', { name: 'Vergelijken met draaiende versie' }).click();
      await expect(page).toHaveURL(new RegExp(`compare=.+,${version}`));
      await expect(
        page.locator('.diff__line--add').filter({ hasText: 'UploadEchoV2' }).first(),
      ).toBeVisible();

      await page.getByRole('button', { name: `Acties voor versie ${version}` }).click();
      await page.getByRole('menuitem', { name: 'Versie verwijderen' }).click();
      const remove = page.getByRole('dialog', { name: 'Versie verwijderen?' });
      await expect(remove).toContainText(version);
      const deleted = page.waitForResponse((r) => r.request().method() === 'DELETE');
      await remove.getByRole('button', { name: 'Verwijderen' }).click();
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
      await page.getByRole('button', { name: 'Acties voor PaymentsDemo' }).click();
      await page.getByRole('menuitem', { name: 'Herladen' }).click();
      const dialog = page.getByRole('dialog', { name: 'Configuratie herladen?' });
      await expect(dialog).toContainText('PaymentsDemo');
      const sent = page.waitForResponse(
        (r) =>
          r.url().endsWith('/iaf/api/configurations/PaymentsDemo') &&
          r.request().method() === 'PUT',
      );
      await dialog.getByRole('button', { name: 'Herladen' }).click();
      expect((await sent).status()).toBe(202);
      await expect(page.getByText(/herladen van “PaymentsDemo” geaccepteerd/)).toBeVisible();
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
      await expect(page.getByRole('link', { name: 'Configuratie uploaden' })).toHaveCount(0);
      await page.getByRole('link', { name: DB_CONFIG }).click();
      await expect(page.getByRole('heading', { name: `Versies van ${DB_CONFIG}` })).toBeVisible();
      await page
        .getByRole('button', { name: /^Acties voor versie / })
        .first()
        .click();
      await expect(page.getByRole('menuitem', { name: /Versie verwijderen/ })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await page.keyboard.press('Escape');

      await page.goto(path + '#/configurations?name=PaymentsDemo&adapter=PaymentEcho');
      await expect(page.getByText(/gemarkeerd op regel \d+/)).toBeVisible();

      await page.goto(path + '#/configurations/upload');
      await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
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
      await expect(page.getByText(/10 van 10 regels/)).toBeVisible();
      await page.getByLabel('Niveau').selectOption('ERROR');
      await expect(page.getByText('4 van 4 gevonden regels (10 in totaal)')).toBeVisible();
      await expect(page.getByText('PipeRunException: synthetic failure')).toBeVisible();
      await page
        .getByRole('navigation', { name: 'Genoemd in deze regels' })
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
      await expect(page.getByText('Lijst afgebroken')).toBeVisible();
      await expect(page.getByText('Deze map bevat 30 items; Frank toont er 25')).toBeVisible();
      await page.getByRole('button', { name: 'Zoek “29” op de server' }).click();
      await expect(
        page.getByRole('link', { name: 'parity-rotated-29.log', exact: true }),
      ).toBeVisible();
      await expect(page.getByText('Lijst afgebroken')).toBeHidden();
    });

    test('reads settings without edit controls; the server refuses changes', async ({ page }) => {
      await page.goto(path + '#/logging/settings');
      await expect(page.getByLabel('Root-logniveau')).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Herconfigureren' })).toBeDisabled();
      await expect(page.getByRole('link', { name: 'Logger toevoegen' })).toHaveCount(0);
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
      await expect(page.getByRole('heading', { name: 'Verbindingen' })).toBeVisible();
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
      await expect(page.getByRole('heading', { name: 'Logger toevoegen', level: 1 })).toBeVisible();
      await page.getByLabel('Loggernaam').fill(logger);
      await page.getByLabel('Niveau').selectOption('DEBUG');
      await page.getByRole('button', { name: 'Toevoegen' }).click();
      const added = page.waitForResponse(
        (r) => r.url().endsWith('/server/logging/settings') && r.request().method() === 'POST',
        { timeout: 60_000 },
      );
      await page
        .getByRole('dialog', { name: 'Logger toevoegen' })
        .getByRole('button', { name: 'Toevoegen' })
        .click();
      expect((await added).status()).toBeLessThan(300);
      await expect(page).toHaveURL(/#\/logging\/settings\?q=org\.parity\.live$/);
      const level = page.getByLabel(`Niveau van ${logger}`);
      await expect(level).toHaveValue('DEBUG');

      await level.selectOption('WARN');
      await page
        .getByRole('dialog', { name: 'Logdefinitie wijzigen' })
        .getByRole('button', { name: 'Niveau wijzigen' })
        .click();
      await expect(page.getByText(`Logger ${logger} staat nu op WARN.`)).toBeVisible();
      await expect(level).toHaveValue('WARN');

      await page.getByRole('button', { name: 'Herconfigureren' }).click();
      await page
        .getByRole('dialog', { name: 'Log4j2 herconfigureren' })
        .getByRole('button', { name: 'Herconfigureren' })
        .click();
      await expect(page.getByText('Logdefinities opnieuw geladen.')).toBeVisible();
      await expect(page.getByLabel(`Niveau van ${logger}`)).toHaveCount(0);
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
      await expect(page.getByText(/Je browser staat op Europe\/Amsterdam/)).toBeVisible();
      const nightly = page.getByRole('row', { name: /Parity nightly ping/ });
      await expect(nightly).toContainText('cron 0 0 3 * * ?');
      // Volgende uitvoering om 03:00 servertijd, niet 04:00 browsertijd.
      await expect(nightly).toContainText(', 03:00:00');
      await expect(page.getByRole('button', { name: 'Scheduler pauzeren' })).toBeDisabled();
      await expect(page.getByRole('link', { name: 'Job toevoegen' })).toHaveCount(0);
      // Eerst in beeld: scrollen sluit een open actiemenu.
      await nightly.scrollIntoViewIfNeeded();
      await nightly.getByRole('button', { name: 'Acties voor Parity nightly ping' }).click();
      await expect(page.getByRole('menuitem', { name: /Nu uitvoeren/ })).toBeDisabled();
      await page.keyboard.press('Escape');
      const refused = await page.request.put(
        '/iaf/api/schedules/SchedulerDemo/jobs/Parity%20hourly%20ping',
        { data: { action: 'pause' } },
      );
      expect(refused.ok()).toBeFalsy();
      await page.goto(path + '#/scheduler/new');
      await expect(page.getByRole('heading', { name: 'Geen toegang' })).toBeVisible();
    });

    test('reads monitors and triggers; raise, edit and delete are unavailable and refused', async ({
      page,
    }) => {
      await page.goto(path + '#/monitors?configuration=SchedulerDemo');
      const card = page.getByRole('listitem').filter({ hasText: 'Parity pipe exception' });
      await expect(card).toContainText('Adapters: ScheduledPing');
      await expect(card).toContainText('3× in 600 s');
      await expect(card.getByRole('button', { name: 'Alarm activeren' })).toBeDisabled();
      await expect(card.getByRole('button', { name: 'Verwijderen', exact: true })).toBeDisabled();
      await expect(card.getByRole('link', { name: /Trigger toevoegen/ })).toHaveCount(0);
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
      await expect(card.getByRole('button', { name: 'Alarm activeren' })).toBeEnabled();
      await expect(card.getByRole('button', { name: 'Wijzigen' }).first()).toBeEnabled();
      await expect(card.getByRole('button', { name: 'Verwijderen', exact: true })).toBeDisabled();
      await expect(card.getByRole('button', { name: /Trigger .* verwijderen/ })).toBeDisabled();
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
        await page.getByRole('link', { name: 'Job toevoegen' }).click();
        await page.getByLabel('Naam', { exact: true }).fill(JOB);
        await page.getByLabel('Jobgroep', { exact: true }).fill('ParityLive');
        await page.getByLabel('Configuratie', { exact: true }).selectOption('SchedulerDemo');
        await page.getByLabel('Adapter', { exact: true }).selectOption('ScheduledPing');
        await expect(page.getByLabel('Listener', { exact: true })).toHaveValue('SchedulerDemoPing');
        await page.getByLabel('Cronexpressie', { exact: true }).fill('0 30 5 * * ?');
        await page.getByLabel('Bericht', { exact: true }).fill('parity-live');
        await page.getByRole('button', { name: 'Toevoegen' }).click();
        const dialog = page.getByRole('dialog', { name: 'Job toevoegen' });
        await expect(dialog).toContainText('cron 0 30 5 * * ? (Etc/UTC (UTC+00:00))');
        await dialog.getByRole('button', { name: 'Toevoegen' }).click();
        await expect(page).toHaveURL(/group=ParityLive/);
        const row = page.getByRole('row', { name: new RegExp(JOB) });
        await expect(row).toContainText('Database');
        await expect(row).toContainText(', 05:30:00');

        await row.getByRole('button', { name: `Acties voor ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Pauzeren' }).click();
        await page
          .getByRole('dialog', { name: 'Job pauzeren' })
          .getByRole('button', { name: 'Pauzeren' })
          .click();
        await expect(row).toContainText('Gepauzeerd');
        await row.getByRole('button', { name: `Acties voor ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Hervatten' }).click();
        await page
          .getByRole('dialog', { name: 'Job hervatten' })
          .getByRole('button', { name: 'Hervatten' })
          .click();
        await expect(row).toContainText('Actief');

        await row.getByRole('button', { name: `Acties voor ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Wijzigen' }).click();
        await expect(page.getByLabel('Cronexpressie', { exact: true })).toHaveValue('0 30 5 * * ?');
        await page.getByLabel('Cronexpressie', { exact: true }).fill('0 45 6 * * ?');
        await page.getByRole('button', { name: 'Wijzigen' }).click();
        await page
          .getByRole('dialog', { name: 'Job wijzigen' })
          .getByRole('button', { name: 'Wijzigen' })
          .click();
        await expect(row).toContainText('cron 0 45 6 * * ?');

        await row.getByRole('button', { name: `Acties voor ${JOB}` }).click();
        await page.getByRole('menuitem', { name: 'Verwijderen' }).click();
        await page
          .getByRole('dialog', { name: 'Job verwijderen' })
          .getByRole('button', { name: 'Verwijderen' })
          .click();
        await expect(page.getByText(`Job “${JOB}” (ParityLive) is verwijderd.`)).toBeVisible();
        await expect(page.getByRole('row', { name: new RegExp(JOB) })).toHaveCount(0);
      } finally {
        await page.request.delete(`/iaf/api/schedules/ParityLive/jobs/${encodeURIComponent(JOB)}`);
      }
    });

    test('runs a configured job once and keeps its schedule', async ({ page }) => {
      await page.goto(path + '#/scheduler?group=SchedulerDemo&q=hourly');
      const row = page.getByRole('row', { name: /Parity hourly ping/ });
      await expect(row).toContainText('elke 1 uur');
      await row.getByRole('button', { name: 'Acties voor Parity hourly ping' }).click();
      await expect(page.getByRole('menuitem', { name: /Verwijderen/ })).toBeDisabled();
      await page.getByRole('menuitem', { name: 'Nu uitvoeren' }).click();
      const run = page.waitForResponse((r) => r.request().method() === 'PUT');
      await page
        .getByRole('dialog', { name: 'Job nu uitvoeren' })
        .getByRole('button', { name: 'Nu uitvoeren' })
        .click();
      expect((await run).status()).toBe(202);
      await expect(
        page.getByText('Job “Parity hourly ping” (SchedulerDemo) is gestart.'),
      ).toBeVisible();
      await expect(row).toContainText('elke 1 uur');
    });

    test('adds a monitor and trigger, raises and clears the alarm and removes both', async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await page.request.delete(monitorApi);
      try {
        await page.goto(path + '#/monitors?configuration=SchedulerDemo');
        await page.getByRole('link', { name: 'Monitor toevoegen' }).click();
        await page.getByLabel('Naam', { exact: true }).fill(MONITOR);
        await page.getByRole('button', { name: 'Toevoegen' }).click();
        await page
          .getByRole('dialog', { name: 'Monitor toevoegen' })
          .getByRole('button', { name: 'Toevoegen' })
          .click();
        const card = page.getByRole('listitem').filter({ hasText: MONITOR });
        await expect(card).toContainText('Deze monitor heeft geen triggers.');

        await card.getByRole('link', { name: `Trigger toevoegen aan ${MONITOR}` }).click();
        await page.getByRole('checkbox', { name: 'Receiver Shutdown' }).check();
        await page.getByRole('radio', { name: 'Per bron' }).check();
        await page.getByRole('checkbox', { name: 'ScheduledPing / ScheduledPingReceiver' }).check();
        await page.getByRole('button', { name: 'Toevoegen' }).click();
        await page
          .getByRole('dialog', { name: 'Trigger toevoegen' })
          .getByRole('button', { name: 'Toevoegen' })
          .click();
        await expect(card).toContainText('Bronnen: ScheduledPing / ScheduledPingReceiver');

        await card.getByRole('button', { name: 'Alarm activeren' }).click();
        await page
          .getByRole('dialog', { name: 'Alarm activeren' })
          .getByRole('button', { name: 'Alarm activeren' })
          .click();
        await expect(card).toContainText('Alarm · WARNING');
        await expect(card.getByRole('button', { name: 'Verwijderen', exact: true })).toBeDisabled();
        await card.getByRole('button', { name: 'Alarm wissen' }).click();
        await page
          .getByRole('dialog', { name: 'Alarm wissen' })
          .getByRole('button', { name: 'Alarm wissen' })
          .click();
        await expect(card).toContainText('Geen alarm');

        await card.getByRole('button', { name: /Trigger .* verwijderen/ }).click();
        await page
          .getByRole('dialog', { name: 'Trigger verwijderen' })
          .getByRole('button', { name: 'Verwijderen' })
          .click();
        await expect(card).toContainText('Deze monitor heeft geen triggers.');
        await card.getByRole('button', { name: 'Verwijderen', exact: true }).click();
        await page
          .getByRole('dialog', { name: 'Monitor verwijderen' })
          .getByRole('button', { name: 'Verwijderen' })
          .click();
        await expect(page.getByText(`Monitor “${MONITOR}” verwijderd.`)).toBeVisible();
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
      await expect(page.getByLabel('Adapter', { exact: true })).toHaveValue('GreetingEcho');
      await page.getByLabel('Tekst', { exact: true }).fill('<person><name>Ada</name></person>');
      await page.getByRole('button', { name: 'Sessiesleutel toevoegen' }).click();
      await page.getByLabel('Naam 1').fill('kanaal');
      await page.getByLabel('Waarde 1').fill('console');
      await page.getByRole('button', { name: 'Uitvoeren…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Pipeline uitvoeren' });
      await expect(dialog).toContainText('FrankConsoleIssue4 · LOC');
      const response = page.waitForResponse((r) => r.url().endsWith('/iaf/api/test-pipeline'));
      await dialog.getByRole('button', { name: 'Uitvoeren' }).click();
      expect((await response).status()).toBe(200);
      await expect(page.getByText('Geslaagd')).toBeVisible();
      await expect(page.getByLabel('Uitvoer van de pipeline')).toHaveText(
        '<greeting kanaal="console">Hallo Ada</greeting>',
      );
      await expect(page.getByRole('link', { name: 'Adapter in Status' })).toHaveAttribute(
        'href',
        /configuration=TestingDemo&adapter=GreetingEcho/,
      );
    });

    test('shows the ERROR outcome of the rejecting adapter', async ({ page }) => {
      await page.goto(path + '#/test-pipeline?configuration=TestingDemo&adapter=RejectingCheck');
      await page.getByLabel('Tekst', { exact: true }).fill('<x/>');
      await page.getByRole('button', { name: 'Uitvoeren…' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Uitvoeren' }).click();
      await expect(page.getByText('Mislukt')).toBeVisible();
      await expect(page.getByLabel('Uitvoer van de pipeline')).toContainText('Reject');
    });

    test('calls the synthetic web service listener', async ({ page }) => {
      await page.goto(path + '#/test-service-listener?service=urn:testingdemo:greeting');
      await expect(page.getByLabel('Service', { exact: true })).toHaveValue(
        'urn:testingdemo:greeting',
      );
      await page.getByLabel('Tekst', { exact: true }).fill('<person><name>Bo</name></person>');
      await page.getByRole('button', { name: 'Aanroepen…' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Aanroepen' }).click();
      await expect(page.getByLabel('Antwoord van de service')).toHaveText(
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
      const embedded = page.getByRole('region', { name: 'Ingebed via de bestaande servlet' });
      await expect(embedded.getByRole('listitem').nth(1)).toContainText('Beschikbaar');
      await expect(embedded.getByRole('listitem').nth(2)).toContainText(
        'Uitgeschakeld op deze instantie',
      );
      await expect(
        page
          .getByRole('region', { name: 'Herontworpen in de console' })
          .getByRole('listitem')
          .first(),
      ).toContainText('Geen toegang voor jouw rol');
      await page.goto(path + '#/test-pipeline');
      await expect(page.getByText('Geen toegang').first()).toBeVisible();
      await page.goto(path + '#/test-service-listener');
      await expect(page.getByRole('button', { name: 'Aanroepen…' })).toBeDisabled();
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
      await expect(database.getByRole('listitem').first()).toContainText(
        'Geen toegang voor jouw rol',
      );
      await expect(
        page.getByRole('region', { name: 'Diagnostiek en versie' }).getByRole('link', {
          name: 'Frank!Doc',
        }),
      ).toBeVisible();

      await page.goto(path + '#/ibisstore-summary?datasource=jdbc/frankconsoleissue4');
      await expect(
        page.getByRole('heading', { name: 'Samenvatting · jdbc/frankconsoleissue4' }),
      ).toBeVisible();
      await expect(page.getByRole('rowheader', { name: 'invoices' })).toBeVisible();

      await page.goto(path + '#/security-items');
      await expect(page.getByText('IbisObserver · jouw rol')).toBeVisible();
      await expect(page.getByRole('rowheader', { name: 'jdbc/frankconsoleissue4' })).toBeVisible();

      await page.goto(path + '#/webservices');
      await expect(page.getByRole('rowheader', { name: '/advanced/ping' })).toBeVisible();

      await page.goto(path + '#/jms/browse-queue');
      await expect(page.getByText('geen JMS connection factories')).toBeVisible();

      await page.goto(path + '#/jdbc/execute-query');
      await expect(page.getByText('Geen toegang').first()).toBeVisible();
      await page.goto(path + '#/jdbc/browse-tables');
      await expect(page.getByText('Geen toegang').first()).toBeVisible();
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
      await page.getByRole('button', { name: 'Verbinden' }).click();
      await expect(page.getByText('Verbonden', { exact: true })).toBeVisible();
      await page.getByLabel('Testbericht').fill('parity-ping');
      await page.getByRole('button', { name: 'Versturen' }).click();
      await expect(page.getByRole('log')).toContainText('Ontvangen op /event/test');
      await expect(page.getByRole('log')).toContainText('parity-ping');
    });
  });

  test.describe('as Tester', () => {
    test.use({ httpCredentials: { username: 'parity-tester', password: 'local-tester-only' } });

    test('runs a read query directly and a mutation on an isolated table after confirming', async ({
      page,
    }) => {
      await page.goto(path + '#/jdbc/execute-query');
      await expect(page.getByLabel('Datasource')).toHaveValue('jdbc/frankconsoleissue4');
      await page.getByLabel('Resultaatformaat').selectOption('json');
      await page.getByLabel('Query', { exact: true }).fill('select count(*) as N from IBISSTORE');
      await page.getByRole('button', { name: 'Uitvoeren', exact: true }).click();
      await expect(page.getByRole('columnheader', { name: 'N' })).toBeVisible();

      await page
        .getByLabel('Query', { exact: true })
        .fill('create table if not exists CONSOLE_PARITY_TMP (ID INT)');
      await page.getByRole('button', { name: 'Uitvoeren…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Query uitvoeren' });
      await expect(dialog).toContainText('FrankConsoleIssue4 · LOC');
      await dialog.getByRole('button', { name: 'Query uitvoeren' }).click();
      await expect(page.getByRole('heading', { name: 'Resultaat' })).toBeVisible();

      await page.goto(
        path + '#/jdbc/browse-tables?datasource=jdbc/frankconsoleissue4&table=CONSOLE_PARITY_TMP',
      );
      await expect(page.getByRole('heading', { name: '0 rijen' })).toBeVisible();
    });
  });

  test.describe('as Administrator', () => {
    test.use({ httpCredentials: { username: 'parity-admin', password: 'local-admin-only' } });

    test('browses IBISSTORE and generates Liquibase SQL without running it', async ({ page }) => {
      await page.goto(
        path + '#/jdbc/browse-tables?datasource=jdbc/frankconsoleissue4&table=IBISSTORE&maxRow=3',
      );
      await expect(page.getByRole('heading', { name: '3 rijen' })).toBeVisible();
      await page.goto(path + '#/liquibase');
      await expect(page.getByLabel('Configuratie', { exact: true })).toHaveValue('IAF_Util');
      await page
        .getByLabel('Changelog', { exact: true })
        .setInputFiles('test/liquibase/IAF_DatabaseChangelog.xml');
      await page.getByRole('button', { name: 'SQL genereren' }).click();
      await expect(page.getByRole('region', { name: 'Gegenereerde SQL' })).toContainText(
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
    const summary = page.getByRole('region', { name: 'Samenvatting' });
    await expect(summary.getByText('Berichten verwerkt')).toBeVisible();
    await expect(summary.getByRole('figure', { name: /Toestand van adapters/ })).toBeVisible();
    await page.goto(path + '#/MessagesDemo/adapter/InvoiceProcessor/statistics');
    const hourly = page.getByRole('figure', { name: /Ontvangen per uur van de dag/ });
    await expect(hourly).toContainText('sinds start (UTC)');
    await hourly.getByRole('button', { name: 'Toon als tabel' }).click();
    await expect(hourly.getByRole('row')).toHaveCount(25);
    await expect(page.getByRole('figure', { name: /Duur per pipe/ })).toContainText(
      'RejectInvoice',
    );
    await page.goto(path + '#/statistics?sort=fouten');
    await expect(page.getByRole('table').getByRole('row').nth(1)).toContainText('InvoiceProcessor');
  });
});
