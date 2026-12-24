import * as fs from 'fs';
import * as path from 'path';
import { SheetsClient } from './client';
import { normalizeTestId } from './cache';
import { setLoadInfo } from './load-info';
import { checkMaxQuarantine } from './policy';
import type { SkipperConfig, SkipperLoadSource, SkipperMode, TestMetadata } from './types';

const DISK_CACHE_FILE = path.join(process.cwd(), '.skipper-cache.json');

interface DiskCacheData {
  /** Identifies the configuration that produced the entries; see cacheKey(). */
  key?: string;
  timestamp: number;
  entries: Record<string, string | null>;
  details?: Record<string, TestMetadata>;
}

function cacheKey(config: SkipperConfig): string {
  return JSON.stringify([
    config.spreadsheetId,
    config.sheetName ?? null,
    config.referenceSheets ?? [],
  ]);
}

function readDiskCache(ttlSeconds: number, key: string): DiskCacheData | null {
  try {
    const raw = fs.readFileSync(DISK_CACHE_FILE, 'utf8');
    const data = JSON.parse(raw) as DiskCacheData;
    // Files without a key (older versions) or with another key are a miss.
    if (data.key === key && (Date.now() - data.timestamp) / 1000 <= ttlSeconds) return data;
  } catch {
    // file missing or invalid — no cache available
  }
  return null;
}

function writeDiskCache(data: Omit<DiskCacheData, 'timestamp'>): void {
  try {
    fs.writeFileSync(DISK_CACHE_FILE, JSON.stringify({ ...data, timestamp: Date.now() }));
  } catch {
    // non-fatal — cache write failure is ignored
  }
}

/**
 * SkipperResolver is the primary interface used by framework plugins.
 *
 * Lifecycle:
 * 1. Call `initialize()` once before tests run (in globalSetup / before hook).
 * 2. Call `isTestEnabled(testId)` per test to decide whether to skip.
 * 3. In sync mode, call `toJSON()` to serialize the cache for cross-process sharing.
 * 4. In worker processes, use `SkipperResolver.fromJSON()` to rehydrate.
 */
export class SkipperResolver {
  private readonly client: SheetsClient;
  private readonly config: SkipperConfig;
  /** normalized testId → disabledUntil ISO string (null = no date = enabled) */
  private cache: Map<string, string | null> = new Map();
  private initialized = false;
  /** When true, all tests are enabled (fail-open fallback with no valid cache). */
  private allEnabled = false;
  /** Where the skip list came from on the last `initialize()` (null until it completes). */
  private source: SkipperLoadSource | null = null;

  constructor(config: SkipperConfig) {
    this.config = config;
    this.client = new SheetsClient(config);
  }

  /**
   * Fetches the spreadsheet and populates the in-memory cache.
   * Must be called once before `isTestEnabled()`.
   *
   * On API failure:
   * - If a valid `.skipper-cache.json` exists within SKIPPER_CACHE_TTL seconds, it is used.
   * - Otherwise, if SKIPPER_FAIL_OPEN is not "false", all tests are enabled (fail-open).
   * - Otherwise (SKIPPER_FAIL_OPEN=false), the original error is re-thrown.
   *
   * The two fallback paths always print a warning (not only with SKIPPER_DEBUG),
   * because they change which tests run.
   *
   * @returns where the skip list was loaded from: `'api'`, `'cache'` or `'fail-open'`.
   */
  async initialize(): Promise<SkipperLoadSource> {
    const ttl = parseInt(process.env.SKIPPER_CACHE_TTL ?? '300', 10);
    const failOpen = process.env.SKIPPER_FAIL_OPEN !== 'false';

    let entries: Record<string, string | null>;
    let details: Record<string, TestMetadata> = {};
    try {
      const result = await this.client.fetchAll();
      entries = Object.fromEntries(
        result.entries.map((e) => [
          normalizeTestId(e.testId),
          e.disabledUntil ? e.disabledUntil.toISOString() : null,
        ]),
      );
      details = Object.fromEntries(
        result.entries
          .filter((e) => e.owner || e.issue || e.reason)
          .map(({ testId, owner, issue, reason }) => [
            normalizeTestId(testId),
            { owner, issue, reason },
          ]),
      );
      writeDiskCache({ key: cacheKey(this.config), entries, details });
      this.source = 'api';
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const cached = readDiskCache(ttl, cacheKey(this.config));
      if (cached !== null) {
        console.warn(
          `[skipper] Could not load the spreadsheet (${reason}) — using cached skip list (SKIPPER_CACHE_TTL).`,
        );
        entries = cached.entries;
        details = cached.details ?? {};
        this.source = 'cache';
      } else if (failOpen) {
        console.warn(
          `[skipper] Could not load the spreadsheet (${reason}) and no valid cache — ` +
            'running all tests, including disabled ones (SKIPPER_FAIL_OPEN=true).',
        );
        this.allEnabled = true;
        this.initialized = true;
        this.source = 'fail-open';
        setLoadInfo({ source: this.source, details: {} });
        return this.source;
      } else {
        throw err;
      }
    }

    // Outside the try: a policy failure must not turn into a cache or fail-open fallback.
    checkMaxQuarantine(entries);
    setLoadInfo({ source: this.source, details });
    this.cache = new Map(Object.entries(entries));
    this.initialized = true;
    return this.source;
  }

  /**
   * Where the skip list came from: `'api'` (fresh spreadsheet), `'cache'`
   * (`.skipper-cache.json` fallback) or `'fail-open'` (all tests enabled).
   * Returns null before `initialize()` has completed.
   */
  getSource(): SkipperLoadSource | null {
    return this.source;
  }

  /**
   * Returns true if the test should run.
   *
   * Logic:
   * - Not in spreadsheet → true (opt-out model: unknown tests run by default)
   * - disabledUntil is null or in the past → true
   * - disabledUntil is in the future → false
   * - allEnabled (fail-open with no cache) → always true
   */
  isTestEnabled(testId: string): boolean {
    if (!this.initialized) {
      throw new Error(
        '[skipper] SkipperResolver.initialize() must be called before isTestEnabled(). ' +
          'Did you forget to add the globalSetup to your config?',
      );
    }

    if (this.allEnabled) return true;

    const normalized = normalizeTestId(testId);
    if (!this.cache.has(normalized)) return true;

    const iso = this.cache.get(normalized);
    if (!iso) return true;

    return new Date(iso) <= new Date();
  }

  /**
   * Serializes the cache for cross-process sharing (e.g. globalSetup → workers).
   * Dates are stored as ISO strings; null means no date (enabled).
   */
  toJSON(): Record<string, string | null> {
    return Object.fromEntries(this.cache);
  }

  /**
   * Rehydrates a resolver from a serialized cache.
   * Used in worker processes that cannot call initialize() again.
   */
  static fromJSON(data: Record<string, string | null>): SkipperResolver {
    // We pass a dummy config since the client is never used after fromJSON
    const resolver = new SkipperResolver({
      spreadsheetId: '',
      credentials: { credentialsBase64: '' },
    });
    resolver.cache = new Map(Object.entries(data));
    resolver.initialized = true;
    return resolver;
  }

  getMode(): SkipperMode {
    const mode = process.env.SKIPPER_MODE;
    if (mode === 'sync') return 'sync';
    return 'read-only';
  }
}
