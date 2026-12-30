import {
  apiParams,
  describeStore,
  detectFormat,
  downloadName,
  encodeMessageId,
  partialFailures,
  payloadView,
  readQuery,
  storeApiPath,
  storePath,
  writeQuery,
} from './message-store';
import { storageRoute } from './app';

const params = (value: string) => new URLSearchParams(value);
const location = {
  configuration: 'Demo',
  adapter: 'Order Processor',
  source: 'receivers' as const,
  sourceName: 'Receiver [1]',
  processState: 'Error',
};

describe('message store helpers', () => {
  it('names every kind of store so audit log, queue and error store are distinguishable', () => {
    expect(describeStore({ source: 'receivers', processState: 'Error' }).kind).toBe('error');
    expect(describeStore({ source: 'receivers', processState: 'Done' }).title).toBe('Auditlog');
    expect(describeStore({ source: 'receivers', processState: 'Available' }).kind).toBe('queue');
    expect(describeStore({ source: 'pipes', processState: 'Done' }).title).toBe(
      'Berichtlog van pipe',
    );
  });

  it('keeps the existing hash path and encodes segments', () => {
    expect(storePath(location)).toBe(
      '/Demo/adapters/Order%20Processor/receivers/Receiver%20%5B1%5D/stores/Error',
    );
    expect(storeApiPath(location)).toBe(
      'configurations/Demo/adapters/Order%20Processor/receivers/Receiver%20%5B1%5D/stores/Error',
    );
    expect(storageRoute(storePath(location))).toBe('list');
    expect(storageRoute(storePath(location) + '/messages/a%2Fb')).toBe('message');
    expect(storageRoute('/Demo/adapter/X/statistics')).toBeNull();
  });

  it('encodes message ids as UTF-8 Base64 for the API', () => {
    expect(encodeMessageId('2')).toBe('Mg==');
    expect(atob(encodeMessageId('a/b'))).toBe('a/b');
    expect(encodeMessageId('é')).toBe('w6k=');
  });

  it('round-trips filters, page, size, sort and columns through the URL', () => {
    const query = readQuery(
      params('correlationId=abc&message=INV&page=3&size=50&sort=ASC&hide=host'),
    );
    expect(query).toEqual({
      filters: { correlationId: 'abc', message: 'INV' },
      page: 3,
      size: 50,
      sort: 'ASC',
      hidden: ['host'],
    });
    expect(writeQuery(query)).toMatchObject({
      correlationId: 'abc',
      page: '3',
      size: '50',
      sort: 'ASC',
    });
    expect(apiParams(query)).toEqual({
      max: '50',
      skip: '100',
      sort: 'ASC',
      correlationId: 'abc',
      message: 'INV',
    });
    expect(readQuery(params('size=7&page=-2&unknown=x'))).toMatchObject({
      size: 20,
      page: 1,
      filters: {},
    });
    expect(writeQuery(readQuery(params('')))).toMatchObject({ page: null, size: null, sort: null });
  });

  it('bounds large payloads and flags invalid or binary content', () => {
    const big = payloadView('<a>' + 'x'.repeat(50_000) + '</a>', 1000);
    expect(big).toMatchObject({ truncated: true, length: 50_007, format: 'xml' });
    expect(big.shown.length).toBe(1000);
    expect(detectFormat('{"a":', () => true)).toBe('invalid-json');
    expect(detectFormat('<a><b></a>', () => false)).toBe('invalid-xml');
    expect(detectFormat('<no message found/>')).toBe('empty');
    const binary = payloadView('ab\u0000\u0001c');
    expect(binary.controlCharacters).toBe(2);
    expect(binary.shown).toBe('ab��c');
  });

  it('reads download names safely and partial batch failures', () => {
    expect(downloadName('attachment; filename="msg-2.xml"', 'x')).toBe('msg-2.xml');
    expect(downloadName(null, 'msg-a/b.txt')).toBe('msg-a_b.txt');
    expect(partialFailures(['could not move [3]'])).toEqual(['could not move [3]']);
    expect(partialFailures(null)).toEqual([]);
    const many = partialFailures(Array.from({ length: 25 }, () => 'y'.repeat(400)));
    expect(many).toHaveLength(21);
    expect(many[0]).toHaveLength(300);
    expect(many[20]).toBe('… en nog 5 andere fouten.');
  });
});
