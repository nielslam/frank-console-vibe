import { HttpErrorResponse } from '@angular/common/http';
import { routes } from './app.routes';
import { destinationFor, isCustomView, sectionOf } from './app';
import {
  ADVANCED_TOOLS,
  HUB_PERMISSIONS,
  browseErrors,
  browseTable,
  connectionFactories,
  customViewUrl,
  customViews,
  filterEndpoints,
  inlineLink,
  jmsForm,
  jmsTargetErrors,
  openApiUrl,
  parseStomp,
  queryErrors,
  queryTable,
  readOnlyQuery,
  socketUrl,
  stompFrame,
  summaryLink,
  unescapeHtml,
  wsdlUrl,
} from './advanced';
import { parseText } from './jdbc-query';
import { NAVIGATION, buildIndex, search } from './search-index';

const observer = new Set([
  'getAdapters',
  'getServiceListeners',
  'getIbisStoreSummary',
  'generateSQL',
  'browseQueue',
  'getMessageBrowsers',
  'getWebServices',
  'getSecurityItems',
]);

describe('advanced tools', () => {
  it('routes every tool with its legacy hash path and gives it a menu group', () => {
    const paths = routes.map((route) => '/' + route.path);
    for (const tool of ADVANCED_TOOLS) {
      expect(paths).toContain(tool.path);
      const item = NAVIGATION.find((entry) => entry.path === tool.path)!;
      expect(['foutopsporing', 'beheer', 'overig']).toContain(item.group);
      expect(item.primary).not.toBe(false);
      expect(item.permission).toBe(tool.permission);
      expect([item.title, ...item.synonyms].map((name) => name.toLowerCase())).toContain(
        tool.legacy.toLowerCase(),
      );
      expect(sectionOf(tool.path)).toBe('advanced');
      expect(destinationFor(tool.path)?.title).toBe(tool.title);
    }
    expect(paths).toContain('/customView/:name');
    const hub = NAVIGATION.find((entry) => entry.path === '/advanced')!;
    expect(hub.group).toBe('overig');
    expect([...hub.permission].sort()).toEqual(
      HUB_PERMISSIONS.filter((p) => p !== 'getServiceListeners').sort(),
    );
  });

  it('keeps the upstream permissions per role: observers browse, only testers query or send', () => {
    const index = buildIndex({ permissions: observer });
    const titles = (term: string) => search(index, term).map((r) => r.title);
    expect(titles('Ibisstore Summary')).toContain('Ibisstore Summary');
    expect(titles('Browse JMS Queue')).toContain('Browse Queue');
    expect(titles('Security Items')).toContain('Security Items');
    expect(titles('Execute JDBC Query')).not.toContain('Execute Query');
    expect(titles('Send JMS Message')).not.toContain('Send Message');
    expect(titles('Browse JDBC Tables')).not.toContain('Browse Tables');
    const tester = buildIndex({
      permissions: new Set([...observer, 'executeJdbcQuery', 'putJmsMessage', 'browseJdbcTable']),
    });
    expect(search(tester, 'execute jdbc')[0]).toMatchObject({
      title: 'Execute Query',
      group: 'Pages',
      url: '/jdbc/execute-query',
    });
  });

  it('recognises custom view routes as context screens', () => {
    expect(isCustomView('/customView/Frank!Doc')).toBe(true);
    expect(isCustomView('/customView')).toBe(false);
    expect(sectionOf('/customView/x')).toBe('advanced');
  });
});

describe('custom views', () => {
  const constants = {
    'customViews.names': 'Doc, Ext,Tab,Broken',
    'customViews.Doc.name': 'Frank!Doc',
    'customViews.Doc.url': 'iaf/frankdoc/',
    'customViews.Ext.name': 'Manual',
    'customViews.Ext.url': 'https://example.org/',
    'customViews.Tab.name': 'Tab',
    'customViews.Tab.url': '/other/',
    'customViews.Tab.target': '_self',
    'customViews.Broken.name': 'Without URL',
  };

  it('reads names, URLs and targets like the existing console and only frames same-origin paths', () => {
    expect(customViews(constants)).toEqual([
      { id: 'Doc', name: 'Frank!Doc', url: 'iaf/frankdoc/', internal: true },
      { id: 'Ext', name: 'Manual', url: 'https://example.org/', internal: false },
      { id: 'Tab', name: 'Tab', url: '/other/', target: '_self', internal: false },
    ]);
    expect(customViews(null)).toEqual([]);
    expect(customViews({ 'customViews.names': '' })).toEqual([]);
    expect(
      customViews({
        'customViews.names': 'J',
        'customViews.J.name': 'J',
        'customViews.J.url': 'javascript:alert(1)',
      })[0].internal,
    ).toBe(false);
    expect(
      customViews({
        'customViews.names': 'P',
        'customViews.P.name': 'P',
        'customViews.P.url': '//evil.example/',
      })[0].internal,
    ).toBe(false);
  });

  it('resolves relative URLs against the server base', () => {
    expect(customViewUrl('/iaf/gui/', 'iaf/frankdoc/')).toBe('/iaf/frankdoc/');
    expect(customViewUrl('/ctx/iaf/gui/', 'iaf/frankdoc/')).toBe('/ctx/iaf/frankdoc/');
    expect(customViewUrl('/ctx/iaf/gui/', '/abs/')).toBe('/abs/');
  });
});

describe('jdbc', () => {
  it('treats only plain SELECT/SHOW text as read-only, matching Frank AUTO', () => {
    expect(readOnlyQuery({ queryType: 'AUTO', query: 'select 1' })).toBe(true);
    expect(readOnlyQuery({ queryType: 'AUTO', query: 'show tables' })).toBe(true);
    expect(readOnlyQuery({ queryType: 'SELECT', query: 'SELECT * FROM x' })).toBe(true);
    expect(readOnlyQuery({ queryType: 'SELECT', query: 'delete from x' })).toBe(false);
    expect(readOnlyQuery({ queryType: 'AUTO', query: '  select 1' })).toBe(false);
    expect(
      readOnlyQuery({ queryType: 'AUTO', query: 'with a as (select 1) select * from a' }),
    ).toBe(false);
    expect(
      readOnlyQuery({
        queryType: 'SELECT',
        query: 'WITH d AS (DELETE FROM x RETURNING *) SELECT 1',
      }),
    ).toBe(false);
    expect(readOnlyQuery({ queryType: 'AUTO', query: 'select 1; delete from x' })).toBe(false);
    expect(readOnlyQuery({ queryType: 'AUTO', query: 'update x set y=1' })).toBe(false);
    expect(readOnlyQuery({ queryType: 'OTHER', query: 'select 1' })).toBe(false);
  });

  it('validates query and browse forms', () => {
    const query = {
      datasource: '',
      query: ' ',
      queryType: 'AUTO',
      resultType: 'csv',
      avoidLocking: false,
      trimSpaces: false,
    };
    expect(queryErrors(query)).toEqual({
      datasource: 'Choose a datasource.',
      query: 'Enter a query.',
    });
    const browse = {
      datasource: 'jdbc/x',
      table: '',
      where: '',
      order: '',
      numberOfRowsOnly: false,
      minRow: 0,
      maxRow: -1,
    };
    expect(Object.keys(browseErrors(browse))).toEqual(['table', 'minRow', 'maxRow']);
    expect(browseErrors({ ...browse, table: 'T', minRow: 1, maxRow: 1 })).toEqual({});
  });

  it('turns query JSON and browse results into tables', () => {
    const json = JSON.stringify({
      fielddefinition: [{ name: 'N' }, { name: 'M' }],
      rowset: [{ N: '8', M: 'x' }],
    });
    expect(queryTable(json)).toEqual({ columns: ['N', 'M'], rows: [['8', 'x']] });
    expect(queryTable('N\n8')).toBeNull();
    expect(
      browseTable({ fielddefinition: { A: 'INT', B: 'VARCHAR' }, result: [{ A: '1', B: 'b' }] }),
    ).toEqual({ columns: ['A', 'B'], rows: [['1', 'b']] });
    expect(browseTable({ result: { r1: { A: '1' } } })).toEqual({ columns: ['A'], rows: [['1']] });
    expect(unescapeHtml('LENGTH(MESSAGE) AS &quot;LENGTH MESSAGE&quot;')).toBe(
      'LENGTH(MESSAGE) AS "LENGTH MESSAGE"',
    );
  });

  it('reads the JSON error body of a text request', () => {
    const error = parseText(
      new HttpErrorResponse({ status: 400, error: '{"error":"Table NOPE not found"}' }),
    );
    expect(error.error).toEqual({ error: 'Table NOPE not found' });
  });

  it('links Ibisstore slots to the message store like the existing console', () => {
    const slot = { id: 's', configuration: 'C', adapter: 'A', receiver: 'R', msgcount: 1 };
    expect(summaryLink('E', slot)).toBe('/C/adapters/A/receivers/R/stores/Error');
    expect(summaryLink('A', slot)).toBe('/C/adapters/A/receivers/R/stores/Done');
    expect(summaryLink('L', { ...slot, receiver: undefined, pipe: 'P' })).toBe(
      '/C/adapters/A/pipes/P/stores/Done',
    );
    expect(summaryLink('A', { id: 'orphan', msgcount: 2 })).toBeNull();
  });
});

describe('messaging and integration', () => {
  it('links inline stores to the receiver list', () => {
    expect(
      inlineLink('Error', {
        configurationName: 'Messages Demo',
        adapterName: 'A',
        receiverName: 'R',
        messageCount: 4,
      }),
    ).toBe('/Messages%20Demo/adapters/A/receivers/R/stores/Error');
  });

  it('ignores the "no connection factories" placeholder and validates the JMS target', () => {
    expect(connectionFactories({ connectionFactories: ['no connection factories found'] })).toEqual(
      [],
    );
    expect(connectionFactories({ connectionFactories: ['jms/qcf'] })).toEqual(['jms/qcf']);
    expect(jmsTargetErrors({ connectionFactory: '', destination: ' ', type: 'QUEUE' })).toEqual({
      connectionFactory: 'Choose a connection factory.',
      destination: 'Enter a destination.',
    });
  });

  it('builds the JMS multipart like SendJmsMessage expects', async () => {
    const input = {
      connectionFactory: 'jms/qcf',
      destination: ' Q.IN ',
      type: 'QUEUE',
      message: '<a/>',
      file: null,
      replyTo: '',
      property: '',
      encoding: '',
      synchronous: true,
      lookupDestination: false,
    };
    const form = jmsForm(input);
    expect(form.get('destination')).toBe('Q.IN');
    expect(form.get('synchronous')).toBe('true');
    expect(form.has('encoding')).toBe(false);
    expect(await (form.get('message') as File).text()).toBe('<a/>');
    const withFile = jmsForm({ ...input, file: new File(['x'], 'batch.zip') });
    expect((withFile.get('file') as File).name).toBe('batch.zip');
    expect(withFile.has('message')).toBe(false);
  });

  it('builds WSDL and OpenAPI links like the existing console', () => {
    expect(wsdlUrl('/iaf/api/', 'IAF_Util', 'ManageDatabase', 'wsdl')).toBe(
      '/iaf/api/webservices/IAF_Util/ManageDatabase.wsdl',
    );
    expect(wsdlUrl('/iaf/api/', 'C', 'A', 'zip')).toBe('/iaf/api/webservices/C/A.zip');
    expect(wsdlUrl('/iaf/api/', 'C', 'A', 'includes')).toBe(
      '/iaf/api/webservices/C/A.wsdl?useIncludes=true',
    );
    expect(openApiUrl('/iaf/api/', '/advanced/ping')).toBe(
      '/iaf/api/webservices/openapi.json?uri=/advanced/ping',
    );
  });

  it('filters discovery endpoints on name, method, path or role', () => {
    const links = [
      { name: 'getJdbc', type: 'GET', href: 'http://h:1/iaf/api/jdbc', roles: ['IbisObserver'] },
      {
        name: 'executeJdbcQuery',
        type: 'POST',
        href: 'http://h:1/iaf/api/jdbc/query',
        roles: ['IbisTester'],
      },
    ];
    expect(filterEndpoints(links, 'tester').map((l) => l.name)).toEqual(['executeJdbcQuery']);
    expect(filterEndpoints(links, '')[0].href).toBe('/iaf/api/jdbc');
  });
});

describe('websocket', () => {
  it('writes and reads STOMP frames', () => {
    expect(stompFrame('SUBSCRIBE', { id: '1', destination: '/event/test' })).toBe(
      'SUBSCRIBE\nid:1\ndestination:/event/test\n\n\0',
    );
    const [connected, message] = parseStomp(
      'CONNECTED\nversion:1.2\nuser-name:obs\n\n\0\nMESSAGE\ndestination:/event/test\n\n{"message":"hi"}\0',
    );
    expect(connected).toEqual({
      command: 'CONNECTED',
      headers: { version: '1.2', 'user-name': 'obs' },
      body: '',
    });
    expect(message.body).toBe('{"message":"hi"}');
    expect(socketUrl({ protocol: 'https:', host: 'x:1' }, '/iaf/api/')).toBe(
      'wss://x:1/iaf/api/ws',
    );
  });
});
