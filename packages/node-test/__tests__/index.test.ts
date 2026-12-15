import * as fs from 'fs';
import * as path from 'path';

const mockSync = jest.fn().mockResolvedValue(undefined);
const mockInitialize = jest.fn();
const mockEmitSummary = jest.fn();

jest.mock('@get-skipper/core', () => ({
  buildReport: jest.fn().mockReturnValue({}),
  emitSummary: (...a: unknown[]) => mockEmitSummary(...a),
  log: jest.fn(),
  warn: jest.fn(),
  SheetsWriter: jest.fn().mockImplementation(() => ({ sync: mockSync })),
  SkipperResolver: jest.fn().mockImplementation(() => ({
    initialize: mockInitialize,
    toJSON: () => ({ 'a.test.js > off': '2999-01-01T00:00:00.000Z' }),
  })),
}));

import { runWithSkipper } from '../src';

const config = { spreadsheetId: 's', credentials: { credentialsBase64: 'dGVzdA==' } };

describe('runWithSkipper() — @get-skipper/node-test', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInitialize.mockResolvedValue('api');
    delete process.env.SKIPPER_MODE;
  });

  it('spawns node --require <register> --test with the cache env, and returns its exit code', async () => {
    let seen: { args: string[]; env: NodeJS.ProcessEnv } | undefined;
    const code = await runWithSkipper(config, ['test/'], '/r.js', async (args, env) => {
      seen = { args, env };
      expect(JSON.parse(fs.readFileSync(env.SKIPPER_CACHE_FILE as string, 'utf8'))).toEqual({
        'a.test.js > off': '2999-01-01T00:00:00.000Z',
      });
      return 3;
    });
    expect(code).toBe(3);
    expect(seen?.args).toEqual(['--require', '/r.js', '--test', 'test/']);
    expect(mockEmitSummary).toHaveBeenCalledTimes(1);
    expect(mockSync).not.toHaveBeenCalled();
    expect(fs.existsSync(path.dirname(seen?.env.SKIPPER_CACHE_FILE as string))).toBe(false);
  });

  it('in sync mode merges the IDs written by every test process, deduplicated', async () => {
    process.env.SKIPPER_MODE = 'sync';
    await runWithSkipper(config, [], '/r.js', async (_args, env) => {
      const dir = env.SKIPPER_DISCOVERED_DIR as string;
      fs.writeFileSync(path.join(dir, '1.json'), JSON.stringify(['a', 'b']));
      fs.writeFileSync(path.join(dir, '2.json'), JSON.stringify(['b', 'c']));
      fs.writeFileSync(path.join(dir, '3.json'), 'not json');
      return 0;
    });
    expect(mockSync).toHaveBeenCalledWith(['a', 'b', 'c']);
  });

  it('in sync mode skips the sync when nothing was discovered', async () => {
    process.env.SKIPPER_MODE = 'sync';
    await runWithSkipper(config, [], '/r.js', async () => 0);
    expect(mockSync).not.toHaveBeenCalled();
  });
});
