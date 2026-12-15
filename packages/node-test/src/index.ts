import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  SkipperResolver,
  SheetsWriter,
  buildReport,
  emitSummary,
  log,
  warn,
} from '@get-skipper/core';
import type { SkipperConfig } from '@get-skipper/core';

export type { SkipperConfig } from '@get-skipper/core';

/**
 * Runs `node --test` with Skipper: loads the sheet once, runs the tests with the register
 * preload (which skips disabled tests), then reports and, in sync mode, syncs the sheet.
 * Resolves with the exit code of the test run.
 *
 * `spawn` is injectable for tests.
 */
export async function runWithSkipper(
  config: SkipperConfig,
  nodeArgs: string[],
  registerPath: string,
  spawn: (args: string[], env: NodeJS.ProcessEnv) => Promise<number>,
): Promise<number> {
  const resolver = new SkipperResolver(config);
  const source = await resolver.initialize();
  if (source === 'api') log('[skipper] Spreadsheet loaded.');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skipper-'));
  const cacheFile = path.join(dir, 'cache.json');
  fs.writeFileSync(cacheFile, JSON.stringify(resolver.toJSON()), 'utf8');

  try {
    const code = await spawn(['--require', registerPath, '--test', ...nodeArgs], {
      ...process.env,
      SKIPPER_CACHE_FILE: cacheFile,
      SKIPPER_DISCOVERED_DIR: dir,
    });

    try {
      emitSummary(buildReport(resolver.toJSON()));
    } catch {
      warn('[skipper] Failed to emit quarantine report.');
    }

    if (process.env.SKIPPER_MODE === 'sync') {
      const ids = new Set<string>();
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.json') || file === 'cache.json') continue;
        try {
          (JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as string[]).forEach((id) =>
            ids.add(id),
          );
        } catch {
          warn(`[skipper] Failed to parse ${file} — skipping.`);
        }
      }
      if (ids.size === 0) {
        log('[skipper] No tests discovered — skipping spreadsheet sync.');
      } else {
        log(`[skipper] Syncing ${ids.size} test(s) to spreadsheet…`);
        await new SheetsWriter(config).sync([...ids]);
      }
    }
    return code;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
