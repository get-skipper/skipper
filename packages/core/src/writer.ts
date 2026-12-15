import { SheetsClient } from './client';
import { normalizeTestId } from './cache';
import { log, warn } from './logger';
import type { SkipperConfig, TestEntry } from './types';

export class SheetsWriter {
  private readonly client: SheetsClient;
  private readonly config: SkipperConfig;

  constructor(config: SkipperConfig) {
    this.config = config;
    this.client = new SheetsClient(config, true);
  }

  /**
   * Reconciles the spreadsheet with the discovered test IDs:
   * - Appends rows for tests not yet in the primary sheet (with empty disabledUntil)
   * - Deletes rows for tests that no longer exist in the suite
   *
   * Only the primary sheet is modified. Reference sheets are never written to.
   * Rows are matched by normalized testId (case-insensitive, whitespace-collapsed).
   * The header row (row 1) is never modified.
   *
   * The sheet is read once to decide whether anything must change and read again
   * immediately before writing, so the row indexes and appended ids are computed from
   * fresh data. Run sync from a single job: this narrows the race, it does not remove it.
   */
  async sync(discoveredIds: string[]): Promise<void> {
    // First pass: decide whether there is anything to do at all.
    if ((await this.plan(discoveredIds, true)).upToDate) return;

    // Another job (matrix shard, parallel workflow) may have changed the sheet since that
    // read. Re-read right before writing and recompute the row indexes and the ids to
    // append from the fresh data, so a concurrent insert cannot shift the rows we delete
    // or make us append a duplicate. Only a few ms of race remain: run sync from a single job.
    const { sheets, sheetName, sheetId, header, toAdd, rowIndicesToDelete, upToDate } =
      await this.plan(discoveredIds, false);
    if (upToDate) return;

    const spreadsheetId = this.config.spreadsheetId;
    const testIdIdx = header.indexOf(this.config.testIdColumn ?? 'testId');
    const disabledUntilCol = this.config.disabledUntilColumn ?? 'disabledUntil';

    // Deletions must be sorted descending to avoid index shifting.
    const deleteRequests = rowIndicesToDelete
      .sort((a, b) => b - a)
      .map((rowIdx) => ({
        deleteDimension: {
          range: { sheetId, dimension: 'ROWS', startIndex: rowIdx, endIndex: rowIdx + 1 },
        },
      }));

    if (deleteRequests.length > 0) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: deleteRequests },
      });
      log(`[skipper] Removed ${deleteRequests.length} obsolete test(s) from spreadsheet.`);
    }

    // Append new rows.
    if (toAdd.length > 0) {
      const headerIdxDisabledUntil = header.indexOf(disabledUntilCol);

      const newRows = toAdd.map((testId) => {
        const row: string[] = new Array(Math.max(testIdIdx + 1, headerIdxDisabledUntil + 1)).fill(
          '',
        );
        row[testIdIdx] = testId;
        if (headerIdxDisabledUntil !== -1) row[headerIdxDisabledUntil] = '';
        return row;
      });

      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: sheetName,
        valueInputOption: 'RAW',
        requestBody: { values: newRows },
      });
      log(`[skipper] Added ${toAdd.length} new test(s) to spreadsheet.`);
    }
  }

  /** Reads the sheet and works out what must be appended and which rows deleted. */
  private async plan(discoveredIds: string[], announce: boolean) {
    // One fetchAll() resolves the sheet name from metadata, fetches existing
    // entries, and returns raw rows and the authenticated Sheets client.
    const { primary, entries: existingEntries, sheets } = await this.client.fetchAll();
    const { sheetName, sheetId, rawRows, header } = primary;

    const testIdCol = this.config.testIdColumn ?? 'testId';

    const normalizedDiscovered = new Set(discoveredIds.map(normalizeTestId));
    const normalizedExisting = new Map<string, TestEntry>(
      existingEntries.map((e) => [normalizeTestId(e.testId), e]),
    );

    const toAdd = discoveredIds.filter((id) => !normalizedExisting.has(normalizeTestId(id)));
    const orphanedNormalized = new Set(
      [...normalizedExisting.keys()].filter((nid) => !normalizedDiscovered.has(nid)),
    );
    const allowDelete = process.env.SKIPPER_SYNC_ALLOW_DELETE === 'true';
    const toRemoveNormalized = allowDelete ? orphanedNormalized : new Set<string>();

    if (announce && orphanedNormalized.size > 0 && !allowDelete) {
      warn(
        `[skipper] ${orphanedNormalized.size} orphaned test(s) found in spreadsheet but not in suite — ` +
          'set SKIPPER_SYNC_ALLOW_DELETE=true to remove them.',
      );
    }

    const upToDate = toAdd.length === 0 && toRemoveNormalized.size === 0;
    if (announce && upToDate) log('[skipper] Spreadsheet is already up to date.');

    const testIdIdx = header.indexOf(testIdCol);

    // 0-based row indices (within rawRows) to delete, skipping header at 0.
    const rowIndicesToDelete: number[] = [];
    for (let i = 1; i < rawRows.length; i++) {
      const id = rawRows[i][testIdIdx] ? String(rawRows[i][testIdIdx]).trim() : '';
      if (id && toRemoveNormalized.has(normalizeTestId(id))) {
        rowIndicesToDelete.push(i);
      }
    }

    return { sheets, sheetName, sheetId, header, toAdd, rowIndicesToDelete, upToDate };
  }
}
