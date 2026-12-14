import {
  NO_REASON,
  groupMessages,
  normaliseReason,
  signatureHash,
  uniqueMessages,
} from './error-groups';

describe('normaliseReason', () => {
  const cases: Array<[string, string]> = [
    [
      'Connection refused to db01.example.com:5432 (JdbcSender)',
      'Connection refused to <host>:<port> (JdbcSender)',
    ],
    [
      'Connection refused to 10.0.3.17:1521 (JdbcSender)',
      'Connection refused to <host>:<port> (JdbcSender)',
    ],
    [
      'java.net.ConnectException: Connection refused (Connection refused) connecting to localhost:8080',
      'java.net.ConnectException: Connection refused (Connection refused) connecting to <host>:<port>',
    ],
    [
      'Pipe [RejectInvoice] <invoice id="INV-A"><total>10</total></invoice>',
      'Pipe [RejectInvoice] <xml>',
    ],
    [
      'Pipe [RejectInvoice] <?xml version="1.0"?>\n<invoice id="INV-LARGE">\n  <line nr="1"><article>SYN',
      'Pipe [RejectInvoice] <xml>',
    ],
    [
      'Pipe [ParseOrder] cannot parse {"orderId": 123, "lines": [1,2]}',
      'Pipe [ParseOrder] cannot parse <json>',
    ],
    [
      'Timeout after 30000 ms waiting for reply on correlationId [6f1c2a9e-1b2c-4d5e-8f90-a1b2c3d4e5f6]',
      'Timeout after <n> ms waiting for reply on correlationId [<uuid>]',
    ],
    [
      'Message with id [FFMSG-1720240000021797260471415950063] already processed',
      'Message with id [<id>] already processed',
    ],
    ["Could not find customer 'Jansen BV' in CRM", 'Could not find customer <value> in CRM'],
    ['File /data/in/2026/orders_8812.csv not found', 'File <path> not found'],
    [
      'Cannot write C:\\frank\\out\\inv-77.xml: access denied',
      'Cannot write <path>: access denied',
    ],
    ['HTTP 500 from https://api.partner.nl/v2/orders/8812?x=1', 'HTTP 500 from <url>'],
    ['HTTP 404 from https://api.partner.nl/v2/orders/1', 'HTTP 404 from <url>'],
    [
      'failed at 2026-12-14T09:15:02.123+01:00 after 3 retries',
      'failed at <time> after <n> retries',
    ],
    ['failed at 09:15:02 on node 4', 'failed at <time> on node <n>'],
    ['ORA-00942: table or view does not exist', 'ORA-00942: table or view does not exist'],
    ['Invalid amounts 12.50, 13.75, 99.10', 'Invalid amounts <n>'],
    ['Lock 0x7f3a9c held by thread 42', 'Lock <id> held by thread <n>'],
    ['Mail to j.jansen@example.org bounced', 'Mail to <email> bounced'],
    ['jdbc:postgresql://db:5432/frank unreachable', '<url> unreachable'],
  ];
  for (const [input, expected] of cases)
    it(`normalises ${JSON.stringify(input.slice(0, 50))}`, () =>
      expect(normaliseReason(input)).toBe(expected));

  it('maps empty and missing reasons to one group', () => {
    expect(normaliseReason('')).toBe(NO_REASON);
    expect(normaliseReason(undefined)).toBe(NO_REASON);
    expect(normaliseReason('   ')).toBe(NO_REASON);
  });

  it('keeps class and adapter names and bounds the length', () => {
    expect(normaliseReason('nl.nn.adapterframework.jdbc.JdbcException: boom')).toBe(
      'nl.nn.adapterframework.jdbc.JdbcException: boom',
    );
    expect(normaliseReason('x '.repeat(400)).length).toBeLessThanOrEqual(240);
  });

  it('gives variants of the same error the same signature hash', () => {
    const a = normaliseReason('Connection refused to db01.example.com:5432 (JdbcSender)');
    const b = normaliseReason('Connection refused to 192.168.1.9:3306 (JdbcSender)');
    expect(signatureHash(a)).toBe(signatureHash(b));
    expect(signatureHash(a)).toMatch(/^[0-9a-f]{8}$/);
    expect(signatureHash('HTTP 500 from <url>')).not.toBe(signatureHash('HTTP 404 from <url>'));
  });
});

describe('groupMessages', () => {
  const messages = [
    { id: '1', insertDate: 300, comment: 'Connection refused to a.example.com:1 (JdbcSender)' },
    { id: '2', insertDate: 100, comment: 'Connection refused to b.example.com:2 (JdbcSender)' },
    { id: '3', insertDate: 200, comment: 'Pipe [Reject] <a>1</a>' },
    { id: '4', insertDate: 500, comment: 'Connection refused to 1.2.3.4:5 (JdbcSender)' },
    { id: '5', comment: '' },
  ];

  it('groups, counts and orders by size with first and last seen', () => {
    const groups = groupMessages(messages);
    expect(groups.map((g) => [g.reason, g.count])).toEqual([
      ['Connection refused to <host>:<port> (JdbcSender)', 3],
      ['Pipe [Reject] <xml>', 1],
      [NO_REASON, 1],
    ]);
    expect(groups[0].ids).toEqual(['1', '2', '4']);
    expect(groups[0].firstSeen).toBe(100);
    expect(groups[0].lastSeen).toBe(500);
    expect(groups[0].sample).toBe('Connection refused to a.example.com:1 (JdbcSender)');
    expect(groups.reduce((sum, g) => sum + g.count, 0)).toBe(messages.length);
  });

  it('returns no groups for no messages and deduplicates loaded pages', () => {
    expect(groupMessages([])).toEqual([]);
    expect(uniqueMessages([...messages, messages[0]]).length).toBe(5);
  });
});
