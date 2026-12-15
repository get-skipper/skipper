import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const mockSyncExports = jest.fn();
const fakeNodeTest: Record<string, unknown> = {};
jest.mock('module', () => ({
  createRequire: () => () => fakeNodeTest,
  syncBuiltinESMExports: () => mockSyncExports(),
}));

const FUTURE = new Date(Date.now() + 86_400_000).toISOString();
const ctx = (fullName: string) => ({
  name: fullName.split(' > ').pop(),
  fullName,
  filePath: path.join(process.cwd(), 'tests/a.test.js'),
  skip: jest.fn(),
});

describe('register — @get-skipper/node-test', () => {
  let dir: string;
  const handlers: Array<() => void> = [];

  beforeEach(() => {
    jest.resetModules();
    mockSyncExports.mockClear();
    handlers.length = 0;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skipper-reg-'));
    fs.writeFileSync(
      path.join(dir, 'cache.json'),
      JSON.stringify({ 'tests/a.test.js > suite > off': FUTURE }),
    );
    process.env.SKIPPER_CACHE_FILE = path.join(dir, 'cache.json');
    process.env.SKIPPER_DISCOVERED_DIR = dir;
    jest.spyOn(process, 'on').mockImplementation(((ev: string, fn: () => void) => {
      if (ev === 'exit') handlers.push(fn);
      return process;
    }) as never);
    fakeNodeTest.test = Object.assign(jest.fn(), { skip: 'orig-skip' });
    fakeNodeTest.it = fakeNodeTest.test;
  });

  afterEach(() => {
    delete process.env.SKIPPER_CACHE_FILE;
    delete process.env.SKIPPER_DISCOVERED_DIR;
    fs.rmSync(dir, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  const load = () => {
    const orig = fakeNodeTest.test as jest.Mock;
    jest.isolateModules(() => require('../src/register'));
    return orig;
  };

  it('does nothing when the launcher did not set SKIPPER_CACHE_FILE', () => {
    delete process.env.SKIPPER_CACHE_FILE;
    const orig = load();
    expect(fakeNodeTest.test).toBe(orig);
    expect(mockSyncExports).not.toHaveBeenCalled();
  });

  it('wraps test/it, keeps their properties, and syncs the ESM exports', () => {
    const orig = load();
    expect(fakeNodeTest.test).not.toBe(orig);
    expect((fakeNodeTest.test as { skip: string }).skip).toBe('orig-skip');
    expect(fakeNodeTest.it).not.toBe(orig);
    expect(mockSyncExports).toHaveBeenCalledTimes(1);
  });

  it('skips a disabled test, runs an enabled one, and keeps the callback arity', () => {
    const orig = load();
    const body = jest.fn();
    const cbBody = jest.fn((_t: unknown, _done: () => void) => undefined);
    (fakeNodeTest.test as (...a: unknown[]) => void)('x', { timeout: 5 }, body);
    (fakeNodeTest.test as (...a: unknown[]) => void)('y', cbBody);
    const [, , wrapped] = orig.mock.calls[0];
    const [, wrappedCb] = orig.mock.calls[1];
    expect(wrapped.length).toBe(1);
    expect(wrappedCb.length).toBe(2);

    const off = ctx('suite > off');
    wrapped(off);
    expect(off.skip).toHaveBeenCalledTimes(1);
    expect(body).not.toHaveBeenCalled();

    const done = jest.fn();
    wrappedCb(ctx('suite > off'), done);
    expect(done).toHaveBeenCalledTimes(1);
    expect(cbBody).not.toHaveBeenCalled();

    const on = ctx('suite > on');
    wrapped(on);
    expect(on.skip).not.toHaveBeenCalled();
    expect(body).toHaveBeenCalledWith(on);
  });

  it('writes the discovered IDs on exit', () => {
    const orig = load();
    (fakeNodeTest.test as (...a: unknown[]) => void)('x', jest.fn());
    orig.mock.calls[0][1](ctx('suite > on'));
    handlers.forEach((h) => h());
    const files = fs.readdirSync(dir).filter((f) => f !== 'cache.json');
    expect(JSON.parse(fs.readFileSync(path.join(dir, files[0]), 'utf8'))).toEqual([
      'tests/a.test.js > suite > on',
    ]);
  });
});
