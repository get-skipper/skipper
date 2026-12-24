import { SheetsClient } from '../src/client';
import { setLoadInfo } from '../src/load-info';
import { checkMaxQuarantine } from '../src/policy';
import { buildReport } from '../src/reporter';

// The instant a test disabled through `today + n` is enabled again.
const enabledAt = (n: number): string => {
  const day = Math.floor(Date.now() / 86400000);
  return new Date((day + n + 1) * 86400000).toISOString();
};
const lastDay = (n: number): string =>
  new Date(Date.parse(enabledAt(n)) - 86400000).toISOString().slice(0, 10);

describe('report source, metadata and policy', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    setLoadInfo(undefined);
  });

  it.each(['api', 'cache', 'fail-open'] as const)('reports the %s source', (source) => {
    setLoadInfo({ source, details: {} });
    expect(buildReport({}).source).toBe(source);
  });

  it('adds the optional columns of suppressed tests', () => {
    setLoadInfo({ source: 'api', details: { a: { owner: 'ann', issue: 'http://x/1' } } });
    expect(buildReport({ a: enabledAt(2) }).tests).toEqual([
      { testId: 'a', disabledUntil: lastDay(2), owner: 'ann', issue: 'http://x/1' },
    ]);
  });

  it('separates expired today from stale, with stale off by default', () => {
    const cache = { today: enabledAt(-1), recent: enabledAt(-31), old: enabledAt(-32) };
    delete process.env.SKIPPER_STALE_DAYS;
    expect(buildReport(cache).stale).toEqual([]);
    process.env.SKIPPER_STALE_DAYS = '30';
    const report = buildReport(cache);
    expect(report.expiredToday).toEqual(['today']);
    expect(report.stale).toEqual(['old']);
  });

  it('warns or fails past SKIPPER_MAX_QUARANTINE_DAYS', () => {
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const cache = { ok: enabledAt(10), long: enabledAt(11) };
    delete process.env.SKIPPER_MAX_QUARANTINE_DAYS;
    checkMaxQuarantine(cache);
    expect(spy).not.toHaveBeenCalled();
    process.env.SKIPPER_MAX_QUARANTINE_DAYS = '10';
    checkMaxQuarantine(cache);
    expect(spy.mock.calls[0][0]).toMatch(/1 test\(s\).*: long$/);
    process.env.SKIPPER_MAX_QUARANTINE_FAIL = 'true';
    expect(() => checkMaxQuarantine(cache)).toThrow('long');
  });

  it('reads owner, issue and reason, and tolerates their absence', async () => {
    const client = new SheetsClient({ spreadsheetId: 'x', credentials: { credentialsBase64: '' } });
    const parse = async (values: string[][]) => {
      const sheets = { spreadsheets: { values: { get: async () => ({ data: { values } }) } } };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (await (client as any).fetchSheet(sheets, 's', 0)).entries[0];
    };
    expect(await parse([['testId', 'owner', 'reason'], ['a', ' ann ', 'flaky']])).toMatchObject({
      owner: 'ann',
      reason: 'flaky',
    });
    expect(await parse([['testId'], ['a']])).not.toHaveProperty('owner');
  });
});
