/** Runs conformance/cases.json, shared by every Skipper port, against a fake Sheets API. */
import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cases: Record<string, any[]> = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../conformance/cases.json'), 'utf8'),
);

/** Tab name → rows, header included. */
let tabs: Record<string, string[][]> = {};
let apiDown = false;
const batchUpdate = jest.fn().mockResolvedValue({});
const append = jest.fn().mockResolvedValue({});

jest.mock('googleapis', () => ({
  google: {
    sheets: () => ({
      spreadsheets: {
        get: async () => {
          if (apiDown) throw new Error('API down');
          const sheets = Object.keys(tabs).map((title, sheetId) => ({
            properties: { title, sheetId },
          }));
          return { data: { sheets } };
        },
        values: {
          get: async ({ range }: { range: string }) => ({ data: { values: tabs[range] } }),
          append,
        },
        batchUpdate,
      },
    }),
  },
}));
jest.mock('google-auth-library', () => ({
  JWT: class {},
  OAuth2Client: class {
    setCredentials() {}
  },
}));

const config = {
  spreadsheetId: 'sheet-id',
  sheetName: 'primary',
  credentials: { credentialsBase64: Buffer.from('{}').toString('base64') },
};
const rows = (data: string[][]) => [['testId', 'disabledUntil'], ...data];
const iso = (d: Date | null) => (d ? d.toISOString().replace('.000Z', 'Z') : null);

// The disk cache path is fixed to the working directory: keep whatever was there.
const cacheFile = path.join(process.cwd(), '.skipper-cache.json');
const previousCache = fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile) : null;
let core: typeof import('../src');

beforeAll(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  process.env.SKIPPER_ACCESS_TOKEN = 'token';
  core = await import('../src');
});

afterAll(() => {
  delete process.env.SKIPPER_ACCESS_TOKEN;
  delete process.env.SKIPPER_FAIL_OPEN;
  delete process.env.SKIPPER_SYNC_ALLOW_DELETE;
  if (previousCache) fs.writeFileSync(cacheFile, previousCache);
  else fs.rmSync(cacheFile, { force: true });
  jest.restoreAllMocks();
});

beforeEach(() => {
  apiDown = false;
  batchUpdate.mockClear();
  append.mockClear();
  fs.rmSync(cacheFile, { force: true });
});

test.each(cases.normalize)('normalizes $input', ({ input, expected }) => {
  expect(core.normalizeTestId(input)).toBe(expected);
});

test.each(cases.dates)('date cell "$cell"', async ({ cell, expected }) => {
  tabs = { primary: rows([['a > t', cell]]) };
  const { entries } = await new core.SheetsClient(config).fetchAll();
  expect(iso(entries[0].disabledUntil)).toBe(expected);
});

test.each(cases.merge)('merge: $name', async ({ primary, references, expected }) => {
  tabs = { primary: rows(primary) };
  const names = references.map((r: string[][], i: number) => {
    tabs[`ref${i}`] = rows(r);
    return `ref${i}`;
  });
  const { entries } = await new core.SheetsClient({ ...config, referenceSheets: names }).fetchAll();
  const got = Object.fromEntries(
    entries.map((e) => [core.normalizeTestId(e.testId), iso(e.disabledUntil)]),
  );
  expect(got).toEqual(expected);
});

test.each(cases.fallback)('fallback: $name', async (c) => {
  tabs = { primary: rows([['a > t', '2999-01-01']]) };
  process.env.SKIPPER_FAIL_OPEN = String(c.failOpen);
  if (c.cache !== 'none') {
    const sheetName = c.cache === 'other-config' ? 'other' : 'primary';
    tabs.other = tabs.primary;
    await new core.SkipperResolver({ ...config, sheetName }).initialize();
    if (c.cache === 'expired') {
      const data = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      fs.writeFileSync(cacheFile, JSON.stringify({ ...data, timestamp: 0 }));
    }
  }
  apiDown = c.fetch === 'error';
  const resolver = new core.SkipperResolver(config);
  if (c.source === 'error') {
    await expect(resolver.initialize()).rejects.toThrow('API down');
    return;
  }
  await expect(resolver.initialize()).resolves.toBe(c.source);
  expect(resolver.isTestEnabled('a > t')).toBe(c.enabled);
});

test.each(cases.sync)('sync: $name', async (c) => {
  tabs = {
    primary: rows(c.primary.map((id: string) => [id, ''])),
    reference: rows(c.reference.map((id: string) => [id, ''])),
  };
  process.env.SKIPPER_SYNC_ALLOW_DELETE = String(c.allowDelete);
  await new core.SheetsWriter({ ...config, referenceSheets: ['reference'] }).sync(c.discovered);

  const deleted = batchUpdate.mock.calls.flatMap(([call]) =>
    call.requestBody.requests.map(
      (r: { deleteDimension: { range: { startIndex: number } } }) =>
        r.deleteDimension.range.startIndex,
    ),
  );
  const appended = append.mock.calls.flatMap(([call]) =>
    call.requestBody.values.map((row: string[]) => row[0]),
  );
  expect(deleted).toEqual(c.deletedRows);
  expect(appended).toEqual(c.appended);
});
