import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const mockSync = jest.fn().mockResolvedValue(undefined);
const mockInitialize = jest.fn();
const mockEmitSummary = jest.fn();

jest.mock('@get-skipper/core', () => {
  const actual = jest.requireActual('@get-skipper/core');
  return {
    buildTestId: actual.buildTestId,
    buildReport: jest.fn().mockReturnValue({}),
    emitSummary: (...a: unknown[]) => mockEmitSummary(...a),
    log: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    SheetsWriter: jest.fn().mockImplementation(() => ({ sync: mockSync })),
    SkipperResolver: Object.assign(
      jest.fn().mockImplementation(() => ({
        initialize: mockInitialize,
        toJSON: () => ({ 'tests/a.js > suite > off': new Date(Date.now() + 86_400_000).toISOString() }),
      })),
      { fromJSON: actual.SkipperResolver.fromJSON },
    ),
  };
});

import { createSkipperPlugin } from '../src';

const config = { spreadsheetId: 's', credentials: { credentialsBase64: 'dGVzdA==' } };
const test = (title: string[], file = 'tests/a.js') => ({ file, titlePath: () => title });

describe('createSkipperPlugin() — @get-skipper/mocha', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInitialize.mockResolvedValue('api');
    delete process.env.SKIPPER_CACHE_FILE;
    delete process.env.SKIPPER_DISCOVERED_DIR;
    delete process.env.SKIPPER_MODE;
  });

  it('beforeEach is a no-op when global setup did not run', () => {
    const skip = jest.fn();
    createSkipperPlugin(config).mochaHooks.beforeEach.call({ skip, currentTest: test(['x']) });
    expect(skip).not.toHaveBeenCalled();
  });

  it('global setup writes the cache and exports its paths', async () => {
    await createSkipperPlugin(config).mochaGlobalSetup();
    const file = process.env.SKIPPER_CACHE_FILE as string;
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toHaveProperty(['tests/a.js > suite > off']);
    expect(process.env.SKIPPER_DISCOVERED_DIR).toBe(path.dirname(file));
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  });

  it('skips disabled tests, runs the rest, flushes discovered IDs and syncs them', async () => {
    const plugin = createSkipperPlugin(config);
    await plugin.mochaGlobalSetup();
    const dir = process.env.SKIPPER_DISCOVERED_DIR as string;

    const skip = jest.fn();
    plugin.mochaHooks.beforeEach.call({ skip, currentTest: test(['suite', 'on']) });
    expect(skip).not.toHaveBeenCalled();
    plugin.mochaHooks.beforeEach.call({ skip, currentTest: test(['suite', 'off']) });
    expect(skip).toHaveBeenCalledTimes(1);

    plugin.mochaHooks.afterAll();
    process.env.SKIPPER_MODE = 'sync';
    await plugin.mochaGlobalTeardown();

    expect(mockEmitSummary).toHaveBeenCalledTimes(1);
    expect(mockSync).toHaveBeenCalledWith(['tests/a.js > suite > on', 'tests/a.js > suite > off']);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('does not sync in read-only mode but still emits the report and cleans up', async () => {
    const plugin = createSkipperPlugin(config);
    await plugin.mochaGlobalSetup();
    const dir = process.env.SKIPPER_DISCOVERED_DIR as string;
    await plugin.mochaGlobalTeardown();
    expect(mockEmitSummary).toHaveBeenCalledTimes(1);
    expect(mockSync).not.toHaveBeenCalled();
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('teardown is a no-op when global setup did not run', async () => {
    await createSkipperPlugin(config).mochaGlobalTeardown();
    expect(mockEmitSummary).not.toHaveBeenCalled();
  });
});
