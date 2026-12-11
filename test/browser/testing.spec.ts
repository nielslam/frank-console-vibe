import { expect, Page, Request, test } from '@playwright/test';

const path = '/iaf/gui/';
const OBSERVER = ['getAdapters', 'getServiceListeners', 'getEnvironmentVariables'];
const TESTER = [...OBSERVER, 'testPipeLine', 'postServiceListener'];

interface Options {
  links?: string[];
  constants?: Record<string, string>;
  servlets?: Record<string, number>;
  result?: (request: Request) => { status?: number; json: unknown };
}

async function mockApi(page: Page, options: Options = {}) {
  const sent: Request[] = [];
  const links = options.links ?? TESTER;
  const servlets = { larva: 200, ladybug: 200, testtool: 404, ...options.servlets };
  await page.route(/\/iaf\/(larva|ladybug|testtool)(\/|\?|$)/, async (route) => {
    const name = /\/iaf\/(larva|ladybug|testtool)/.exec(route.request().url())![1];
    const status = servlets[name as keyof typeof servlets];
    return route.fulfill({
      status,
      contentType: 'text/html',
      body: status === 200 ? `<!doctype html><title>${name}</title><h1>${name} servlet</h1>` : '',
    });
  });
  await page.route('**/iaf/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = decodeURIComponent(url.pathname).replace(/^.*\/iaf\/api\//, '');
    if (p === 'server/info')
      return route.fulfill({
        json: {
          framework: { name: 'FF!', version: '10.3.0' },
          instance: { name: 'FrankTest', version: '' },
          'dtap.stage': 'ACC',
          userName: 'tester',
        },
      });
    if (p === 'securityitems')
      return route.fulfill({ json: { securityRoles: [{ name: 'IbisTester', allowed: true }] } });
    if (url.searchParams.get('allowedRoles') === 'true')
      return route.fulfill({
        json: { links: links.map((name) => ({ name, roles: ['IbisTester'] })) },
      });
    if (request.method() === 'POST') {
      sent.push(request);
      const reply = options.result?.(request) ?? {
        json: { state: 'SUCCESS', result: '<greeting>Hallo Ada</greeting>', message: '<p/>' },
      };
      return route.fulfill({ status: reply.status ?? 200, json: reply.json });
    }
    if (p === 'environmentvariables')
      return route.fulfill({
        json: {
          'Application Constants': {
            Global: {
              'larva.enabled': 'true',
              'testtool.echo2.enabled': 'false',
              'testtool.enabled': 'true',
              ...options.constants,
            },
          },
        },
      });
    if (p === 'adapters')
      return route.fulfill({
        json: {
          'TestingDemo/GreetingEcho': {
            configuration: 'TestingDemo',
            name: 'GreetingEcho',
            description: 'Geeft een begroeting terug',
          },
          'TestingDemo/RejectingCheck': { configuration: 'TestingDemo', name: 'RejectingCheck' },
          'PaymentsDemo/GreetingEcho': { configuration: 'PaymentsDemo', name: 'GreetingEcho' },
        },
      });
    if (p === 'test-servicelistener')
      return route.fulfill({
        json: { services: ['urn:testingdemo:greeting', 'ManageDatabase-ws'] },
      });
    return route.fulfill({ status: 404, json: {} });
  });
  return sent;
}

async function multipart(request: Request): Promise<string> {
  return request.postDataBuffer()?.toString('utf8') ?? '';
}

test.describe('testing section', () => {
  test('overview groups redesigned and embedded tools with availability per role', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(path + '#/testing');
    await expect(page.getByRole('heading', { name: 'Testen', level: 1 })).toBeVisible();
    const redesigned = page.getByRole('region', { name: 'Herontworpen in de console' });
    const embedded = page.getByRole('region', { name: 'Ingebed via de bestaande servlet' });
    await expect(redesigned.getByRole('link')).toHaveText([
      'Pipeline testen',
      'ServiceListener testen',
    ]);
    await expect(embedded.getByRole('link')).toHaveText(['Larva', 'Ladybug', 'Ladybug (legacy)']);
    await expect(embedded.getByRole('listitem').nth(0)).toContainText('Beschikbaar');
    await expect(embedded.getByRole('listitem').nth(2)).toContainText(
      'Uitgeschakeld op deze instantie',
    );
    await expect(
      page
        .getByRole('navigation', { name: 'Hoofdmenu' })
        .getByRole('link', { name: 'Testen-overzicht' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('runs a pipeline with session keys after confirming target and shows the result in context', async ({
    page,
  }) => {
    const sent = await mockApi(page);
    await page.goto(path + '#/test-pipeline?configuration=TestingDemo&adapter=GreetingEcho');
    await expect(page.getByLabel('Configuratie', { exact: true })).toHaveValue('TestingDemo');
    await expect(page.getByLabel('Adapter', { exact: true })).toHaveValue('GreetingEcho');
    await expect(page.getByText('Geeft een begroeting terug')).toBeVisible();
    await page.getByLabel('Tekst', { exact: true }).fill('<person><name>Ada</name></person>');
    await page.getByRole('button', { name: 'Sessiesleutel toevoegen' }).click();
    await expect(page.getByLabel('Naam 1')).toBeFocused();
    await page.keyboard.type('kanaal');
    await page.getByRole('button', { name: 'Uitvoeren…' }).click();
    await expect(page.getByText('Geef elke sessiesleutel een naam en een waarde.')).toBeVisible();
    await expect(page.getByLabel('Naam 1')).toBeFocused();
    await page.getByLabel('Waarde 1').fill('console');
    await page.getByRole('button', { name: 'Uitvoeren…' }).click();

    const dialog = page.getByRole('dialog', { name: 'Pipeline uitvoeren' });
    await expect(dialog).toContainText('FrankTest · ACC');
    await expect(dialog).toContainText('TestingDemo');
    await expect(dialog).toContainText('GreetingEcho');
    await expect(dialog).toContainText('Tekst · 33 tekens');
    await expect(dialog).toContainText('kanaal');
    await expect(dialog.getByRole('button', { name: 'Annuleren' })).toBeFocused();
    expect(sent).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Uitvoeren' }).click();

    await expect(page.getByRole('heading', { name: 'Resultaat' })).toBeFocused();
    await expect(page.getByText('Geslaagd')).toBeVisible();
    await expect(page.getByLabel('Uitvoer van de pipeline')).toHaveText(
      '<greeting>Hallo Ada</greeting>',
    );
    expect(sent).toHaveLength(1);
    const body = await multipart(sent[0]);
    expect(body).toContain('name="configuration"\r\n\r\nTestingDemo');
    expect(body).toContain('name="adapter"\r\n\r\nGreetingEcho');
    expect(body).toContain('name="message"; filename="message"');
    expect(body).toContain('[{"key":"kanaal","value":"console"}]');
    // Bericht en resultaat komen nooit in de URL.
    expect(page.url()).not.toContain('Ada');
    await page.getByRole('link', { name: 'Adapter in Status' }).click();
    await expect(page).toHaveURL(/#\/status\?configuration=TestingDemo&adapter=GreetingEcho$/);
  });

  test('shows an ERROR state and a server refusal without losing the form', async ({ page }) => {
    let calls = 0;
    await mockApi(page, {
      result: () =>
        ++calls === 1
          ? { json: { state: 'ERROR', result: '<errorMessage message="Reject"/>' } }
          : { status: 500, json: { error: 'Access Denied', status: 'Internal Server Error' } },
    });
    await page.goto(path + '#/test-pipeline?configuration=TestingDemo&adapter=RejectingCheck');
    await page.getByLabel('Tekst', { exact: true }).fill('x');
    await page.getByRole('button', { name: 'Uitvoeren…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Uitvoeren' }).click();
    await expect(page.getByText('Mislukt')).toBeVisible();
    await page.getByRole('button', { name: 'Uitvoeren…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Uitvoeren' }).click();
    await expect(page.getByRole('alert')).toContainText('geweigerd voor jouw rol');
    await expect(page.getByLabel('Tekst', { exact: true })).toHaveValue('x');
  });

  test('switching configuration clears the adapter and keeps the choice in the URL', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(path + '#/test-pipeline');
    await expect(page.getByLabel('Adapter', { exact: true })).toBeDisabled();
    await page.getByLabel('Configuratie', { exact: true }).selectOption('PaymentsDemo');
    await page.getByLabel('Adapter', { exact: true }).selectOption('GreetingEcho');
    await expect(page).toHaveURL(/configuration=PaymentsDemo&adapter=GreetingEcho/);
    await page.getByLabel('Configuratie', { exact: true }).selectOption('TestingDemo');
    await expect(page).not.toHaveURL(/adapter=/);
    await page.getByRole('button', { name: 'Uitvoeren…' }).click();
    await expect(page.getByText('Kies een adapter.')).toBeVisible();
    await expect(page.getByLabel('Adapter', { exact: true })).toBeFocused();
  });

  test('calls a service listener after confirmation; observer may only view', async ({ page }) => {
    const sent = await mockApi(page, {
      result: () => ({ json: { state: 'SUCCESS', result: '<greeting>Hallo Bo</greeting>' } }),
    });
    await page.goto(path + '#/test-service-listener');
    await page.getByLabel('Service', { exact: true }).selectOption('urn:testingdemo:greeting');
    await expect(page).toHaveURL(/service=urn(%3A|:)testingdemo(%3A|:)greeting/);
    await page.getByRole('button', { name: 'Aanroepen…' }).click();
    await expect(page.getByText('Geef een bericht of kies een bestand.')).toBeVisible();
    await page.getByLabel('Tekst', { exact: true }).fill('<person><name>Bo</name></person>');
    await page.getByRole('button', { name: 'Aanroepen…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Service aanroepen' });
    await expect(dialog).toContainText('urn:testingdemo:greeting');
    await dialog.getByRole('button', { name: 'Aanroepen' }).click();
    await expect(page.getByLabel('Antwoord van de service')).toHaveText(
      '<greeting>Hallo Bo</greeting>',
    );
    expect(await multipart(sent[0])).toContain('name="service"\r\n\r\nurn:testingdemo:greeting');

    await mockApi(page, { links: OBSERVER });
    await page.goto(path + '#/status');
    await page.goto(path + '#/test-service-listener?service=ManageDatabase-ws');
    await expect(page.getByLabel('Service', { exact: true })).toHaveValue('ManageDatabase-ws');
    await expect(page.getByText('Aanroepen vraagt IbisTester')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aanroepen…' })).toBeDisabled();
  });

  test('observer cannot open Test a PipeLine and does not find it', async ({ page }) => {
    await mockApi(page, { links: OBSERVER });
    await page.goto(path + '#/test-pipeline');
    await expect(page.getByText('Geen toegang').first()).toBeVisible();
    await page.goto(path + '#/testing');
    await expect(page.getByText('Geen toegang voor jouw rol')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Test a PipeLine');
    await expect(page.getByRole('option')).toHaveCount(0);
  });
});

test.describe('embedded tools', () => {
  test('frames Larva after the HEAD check, with pop-out and skip link', async ({ page }) => {
    await mockApi(page);
    await page.goto(path + '#/testing/larva');
    const frame = page.locator('iframe');
    await expect(frame).toHaveAttribute('src', '/iaf/larva/');
    await expect(frame).toHaveAttribute('title', /Larva/);
    await expect(page.frameLocator('iframe').getByRole('heading')).toHaveText('larva servlet');
    await expect(page.getByRole('link', { name: /Openen in nieuw tabblad/ })).toHaveAttribute(
      'href',
      '/iaf/larva/',
    );
    await expect(page.getByRole('link', { name: /Openen in nieuw tabblad/ })).toHaveAttribute(
      'target',
      '_blank',
    );
  });

  test('filters Ladybug on the instance and explains disabled, denied and missing servlets', async ({
    page,
  }) => {
    await mockApi(page, { servlets: { larva: 401 }, constants: { 'testtool.enabled': 'false' } });
    await page.goto(path + '#/testing/ladybug');
    await expect(page.locator('iframe')).toHaveAttribute(
      'src',
      '/iaf/ladybug/?filter-application=FrankTest',
    );
    await expect(page.getByText('De debugger staat uit')).toBeVisible();
    await page.goto(path + '#/testing/larva');
    await expect(page.getByRole('heading', { name: 'Geen toegang voor jouw rol' })).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.goto(path + '#/testing/ladybug-legacy');
    await expect(
      page.getByRole('heading', { name: 'Uitgeschakeld op deze instantie' }),
    ).toBeVisible();
  });
});

test.describe('search and navigation', () => {
  test('task: reach Test a PipeLine via Ctrl/Cmd+K and via the Testen section', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(path + '#/status');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Test a PipeLine');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Pipeline testen', level: 1 })).toBeVisible();
    // Testen is een vaste menugroep: Ladybug is vanaf elk scherm één klik.
    await page
      .getByRole('navigation', { name: 'Hoofdmenu' })
      .getByRole('link', { name: 'Ladybug', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: 'Ladybug', level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Broodkruimelpad' })).toContainText(
      'Ladybug',
    );
  });
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('testing screens fit 390px without horizontal scrolling', async ({ page }) => {
    await mockApi(page);
    for (const route of [
      '#/testing',
      '#/test-pipeline?configuration=TestingDemo&adapter=GreetingEcho',
      '#/test-service-listener',
      '#/testing/larva',
    ]) {
      await page.goto(path + route);
      await expect(page.locator('h1').last()).toBeVisible();
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, route).toBeLessThanOrEqual(0);
    }
  });
});
