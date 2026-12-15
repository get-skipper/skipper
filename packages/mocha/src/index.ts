import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  SkipperResolver,
  SheetsWriter,
  buildReport,
  emitSummary,
  buildTestId,
  log,
  warn,
} from '@get-skipper/core';
import type { SkipperConfig } from '@get-skipper/core';

export type { SkipperConfig } from '@get-skipper/core';

// Minimal Mocha stubs (avoid requiring mocha types as a dependency).
interface MochaContext {
  skip(): void;
  currentTest?: { file?: string; titlePath(): string[] };
}

/**
 * Creates the Mocha root hook plugin that integrates Skipper. Needs Mocha >= 9.2.
 *
 * ```js
 * // skipper.mocha.js — referenced from .mocharc.js: { require: ['./skipper.mocha.js'] }
 * module.exports = require('@get-skipper/mocha').createSkipperPlugin({ spreadsheetId: '...', credentials: { ... } });
 * ```
 *
 * - `mochaGlobalSetup` (main process, once): loads the sheet, writes the resolver cache to a temp
 *   dir and exports its path via env, so `--parallel` workers do not refetch.
 * - `mochaHooks.beforeEach`: skips tests disabled in the sheet and records every test ID.
 * - `mochaHooks.afterAll`: flushes this process's discovered IDs to the temp dir.
 * - `mochaGlobalTeardown` (main process, once): emits the report; in sync mode, syncs the sheet.
 */
export function createSkipperPlugin(config: SkipperConfig) {
  let resolver: SkipperResolver | undefined;
  let discovered: string[] = [];

  function getResolver(): SkipperResolver | undefined {
    if (resolver) return resolver;
    const cacheFile = process.env.SKIPPER_CACHE_FILE;
    if (!cacheFile) return undefined; // global setup did not run: Skipper is off
    resolver = SkipperResolver.fromJSON(JSON.parse(fs.readFileSync(cacheFile, 'utf8')));
    return resolver;
  }

  return {
    async mochaGlobalSetup(): Promise<void> {
      const r = new SkipperResolver(config);
      const source = await r.initialize();
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skipper-'));
      const cacheFile = path.join(dir, 'cache.json');
      fs.writeFileSync(cacheFile, JSON.stringify(r.toJSON()), 'utf8');
      // Set before Mocha spawns its --parallel workers, which inherit the environment.
      process.env.SKIPPER_CACHE_FILE = cacheFile;
      process.env.SKIPPER_DISCOVERED_DIR = dir;
      if (source === 'api') log('[skipper] Spreadsheet loaded.');
    },

    mochaHooks: {
      beforeEach(this: MochaContext): void {
        const r = getResolver();
        const test = this.currentTest;
        if (!r || !test) return;

        const testId = buildTestId(test.file ?? '', test.titlePath());
        discovered.push(testId);
        if (!r.isTestEnabled(testId)) this.skip();
      },

      afterAll(): void {
        const dir = process.env.SKIPPER_DISCOVERED_DIR;
        if (!dir || discovered.length === 0) return;
        const name = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
        fs.writeFileSync(path.join(dir, name), JSON.stringify(discovered));
        discovered = [];
      },
    },

    async mochaGlobalTeardown(): Promise<void> {
      const cacheFile = process.env.SKIPPER_CACHE_FILE;
      const dir = process.env.SKIPPER_DISCOVERED_DIR;
      if (!cacheFile || !dir) return;

      try {
        emitSummary(buildReport(JSON.parse(fs.readFileSync(cacheFile, 'utf8'))));
      } catch {
        warn('[skipper] Failed to emit quarantine report.');
      }

      try {
        if (process.env.SKIPPER_MODE !== 'sync') return;

        const ids = new Set<string>();
        for (const file of fs.readdirSync(dir)) {
          if (!file.endsWith('.json') || file === 'cache.json') continue;
          try {
            const parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as string[];
            parsed.forEach((id) => ids.add(id));
          } catch {
            warn(`[skipper] Failed to parse ${file} — skipping.`);
          }
        }
        if (ids.size === 0) {
          log('[skipper] No tests discovered — skipping spreadsheet sync.');
          return;
        }
        log(`[skipper] Syncing ${ids.size} test(s) to spreadsheet…`);
        await new SheetsWriter(config).sync([...ids]);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        delete process.env.SKIPPER_CACHE_FILE;
        delete process.env.SKIPPER_DISCOVERED_DIR;
      }
    },
  };
}
