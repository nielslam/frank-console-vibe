import { destinationFor, isVersions } from './app';
import { adapterLines } from './configuration-xml';
import {
  checkUpload,
  compareArchives,
  diffLines,
  hasVersions,
  matches,
  parseBuildInfo,
  readCompare,
  sortVersions,
  stateChip,
  uploadFailure,
  uploadOutcomes,
  versionPath,
  writeCompare,
  zipEntries,
  zipText,
} from './configurations';

/** Minimaal zip-archief met opgeslagen (ongecomprimeerde) bestanden; CRC wordt niet gecontroleerd. */
function storedZip(files: Record<string, string>): Uint8Array {
  const encoder = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  let count = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = [...encoder.encode(name)];
    const data = [...encoder.encode(text)];
    const offset = locals.length;
    locals.push(
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...nameBytes,
      ...data,
    );
    central.push(
      ...u32(0x02014b50),
      ...u16(20),
      ...u16(20),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(data.length),
      ...u32(data.length),
      ...u16(nameBytes.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
      ...nameBytes,
    );
    count++;
  }
  const end = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(count),
    ...u16(count),
    ...u32(central.length),
    ...u32(locals.length),
    ...u16(0),
  ];
  return new Uint8Array([...locals, ...central, ...end]);
}

describe('configuration helpers', () => {
  it('only offers versions for database configurations, like the existing console', () => {
    expect(hasVersions({ type: 'DatabaseClassLoader' })).toBe(true);
    expect(hasVersions({ type: 'DirectoryClassLoader' })).toBe(false);
  });

  it('labels state and lets a load exception win', () => {
    expect(stateChip({ name: 'A', state: 'STARTED' })).toEqual({ tone: 'good', label: 'Started' });
    expect(stateChip({ name: 'A', state: 'STARTED', exception: 'boom' }).tone).toBe('error');
  });

  it('searches name, version, loader label and user', () => {
    const row = { name: 'Payments', version: '1_2', type: 'DirectoryClassLoader', user: 'niels' };
    expect(matches(row, 'pay')).toBe(true);
    expect(matches(row, 'directory')).toBe(true);
    expect(matches(row, 'NIELS')).toBe(true);
    expect(matches(row, 'orders')).toBe(false);
  });

  it('encodes configuration and version path segments', () => {
    expect(versionPath('My Config', '1/2 b')).toBe('configurations/My%20Config/versions/1%2F2%20b');
  });

  it('sorts versions newest first and round-trips a compare pair through the URL', () => {
    const sorted = sortVersions([
      { name: 'A', version: '1', created: '2026-01-01 10:00:00' },
      { name: 'A', version: '2', created: '2026-02-01 10:00:00' },
    ]);
    expect(sorted.map((v) => v.version)).toEqual(['2', '1']);
    expect(readCompare(writeCompare(['1,a', '2']))).toEqual(['1,a', '2']);
    expect(readCompare('1,1')).toBeNull();
    expect(readCompare(null)).toBeNull();
  });
});

describe('upload checks', () => {
  const zip = storedZip({
    'Demo/Configuration.xml': '<Configuration/>',
    'Demo/BuildInfo.properties': '# build\nconfiguration.name = Demo\nconfiguration.version=3_x\n',
  });

  it('rejects a wrong file type, an empty file and a non-zip before sending', () => {
    expect(checkUpload({ name: 'gateway.yaml', size: 10 }, null).error).toContain('.yaml');
    expect(checkUpload({ name: 'a.zip', size: 0 }, null).error).toBe('The file is empty.');
    expect(checkUpload({ name: 'a.zip', size: 3 }, null).error).toContain('not a valid zip');
    expect(zipEntries(new TextEncoder().encode('not a zip at all, sorry'))).toBeNull();
  });

  it('requires BuildInfo.properties or a manifest, as Frank does', () => {
    const entries = zipEntries(storedZip({ 'Demo/Configuration.xml': '<C/>' }));
    expect(checkUpload({ name: 'a.jar', size: 9 }, entries).error).toContain('BuildInfo');
    const manifest = zipEntries(storedZip({ 'META-INF/MANIFEST.MF': 'x' }));
    expect(checkUpload({ name: 'a.jar', size: 9 }, manifest)).toEqual({
      detected: [],
      manifestOnly: true,
    });
  });

  it('reads name and version from BuildInfo.properties inside the archive', async () => {
    const entries = zipEntries(zip)!;
    expect(checkUpload({ name: 'demo.zip', size: zip.length }, entries).error).toBeUndefined();
    const info = entries.find((entry) => entry.name.endsWith('BuildInfo.properties'))!;
    expect(parseBuildInfo(await zipText(zip, info))).toEqual({ name: 'Demo', version: '3_x' });
    expect(parseBuildInfo('configuration.name=Demo')).toBeNull();
  });

  it('parses per-configuration upload results and maps known failures', () => {
    expect(uploadOutcomes({ 'Demo: 3_x': 'loaded', 'Other: 1': 'broken' })).toEqual([
      { key: 'Demo: 3_x', name: 'Demo', version: '3_x', ok: true, message: 'Saved' },
      { key: 'Other: 1', name: 'Other', version: '1', ok: false, message: 'broken' },
    ]);
    expect(uploadFailure(500, 'Unique index or primary key violation', false)).toMatch(/^Conflict/);
    expect(uploadFailure(500, 'Access Denied', true)).toContain('refused');
    expect(
      uploadFailure(500, 'no (valid) [META-INF/MANIFEST.MF] or [BuildInfo.properties]', false),
    ).toContain('BuildInfo');
  });
});

describe('version comparison', () => {
  it('shows changed lines with context and collapses the rest', () => {
    const before = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].join('\n');
    const after = ['a', 'b', 'c', 'd', 'e', 'F', 'g', 'h', 'i', 'j', 'k'].join('\n');
    const lines = diffLines(before, after, 1)!;
    expect(lines.filter((l) => l.kind === 'del').map((l) => l.text)).toEqual(['f']);
    expect(lines.filter((l) => l.kind === 'add').map((l) => l.text)).toEqual(['F', 'k']);
    expect(lines[0]).toEqual({ kind: 'gap', text: '4 unchanged lines' });
  });

  it('compares two archives file by file', async () => {
    const one = storedZip({ 'C.xml': '<a/>\n<b/>', 'old.txt': 'x', 'same.xml': 's' });
    const two = storedZip({ 'C.xml': '<a/>\n<c/>', 'new.txt': 'y', 'same.xml': 's' });
    const result = await compareArchives(one, two);
    expect(result.map((file) => [file.path, file.status])).toEqual([
      ['C.xml', 'changed'],
      ['new.txt', 'added'],
      ['old.txt', 'removed'],
      ['same.xml', 'same'],
    ]);
  });
});

describe('configuration routes and XML', () => {
  it('picks the most specific destination and recognises the versions route', () => {
    expect(destinationFor('/configurations/upload')?.title).toBe('Upload Configuration');
    expect(destinationFor('/configurations')?.title).toBe('Show Configuration');
    expect(destinationFor('/configurations/manage')?.title).toBe('Manage Configurations');
    expect(isVersions('/configurations/manage/My%20DB')).toBe(true);
    expect(isVersions('/configurations/manage')).toBe(false);
  });

  it('finds the adapter block to highlight', () => {
    const lines = [
      '<Configuration>',
      '  <Adapter name="A.b">',
      '    <Pipe/>',
      '  </Adapter>',
      '</Configuration>',
    ];
    expect(adapterLines(lines, 'A.b')).toEqual([2, 4]);
    expect(adapterLines(lines, 'Ab')).toBeNull();
    expect(
      adapterLines(
        [
          '<!-- <Adapter name="Beta"/> -->',
          '<Adapter description=">"',
          "  name = 'Beta'>",
          '  <Adapter name="Nested"/>',
          '</Adapter>',
        ],
        'Beta',
      ),
    ).toEqual([2, 5]);
  });
});
