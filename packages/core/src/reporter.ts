import { appendFileSync, writeFileSync } from 'fs';
import { getLoadInfo } from './load-info';
import { DAY_MS, daysFromEnv } from './policy';
import type { SkipperLoadSource, TestMetadata } from './types';

export interface SuppressedTest extends TestMetadata {
  testId: string;
  /** Last day the test is disabled, `YYYY-MM-DD` (UTC). */
  disabledUntil: string;
}

export interface QuarantineReport {
  suppressedCount: number;
  expiringThisWeek: string[];
  reEnabledThisRun: string[];
  quarantineDebtDays: number;
  generatedAt: string;
  /** Where the skip list came from; null when no load happened in this process. */
  source?: SkipperLoadSource | null;
  /** The suppressed tests with their optional spreadsheet columns. */
  tests?: SuppressedTest[];
  /** Re-enabled today: the last disabled day was yesterday. */
  expiredToday?: string[];
  /** Expired more than SKIPPER_STALE_DAYS days ago; empty when the variable is unset. */
  stale?: string[];
}

export function buildReport(cache: Record<string, string | null>): QuarantineReport {
  const now = new Date();
  const oneWeekFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  let suppressedCount = 0;
  let debtMs = 0;
  const expiringThisWeek: string[] = [];
  const reEnabledThisRun: string[] = [];
  const tests: SuppressedTest[] = [];
  const expiredToday: string[] = [];
  const stale: string[] = [];
  const info = getLoadInfo();
  const staleDays = daysFromEnv('SKIPPER_STALE_DAYS');
  const today = Math.floor(now.getTime() / DAY_MS);

  for (const [testId, iso] of Object.entries(cache)) {
    if (!iso) continue;
    const disabledUntil = new Date(iso);
    if (disabledUntil > now) {
      suppressedCount++;
      debtMs += disabledUntil.getTime() - now.getTime();
      if (disabledUntil <= oneWeekFromNow) expiringThisWeek.push(testId);
      const lastDay = new Date(disabledUntil.getTime() - DAY_MS).toISOString().slice(0, 10);
      tests.push({ testId, disabledUntil: lastDay, ...info?.details[testId] });
    } else {
      reEnabledThisRun.push(testId);
      // Days since the test was enabled again, 0 on the first day.
      const age = today - Math.floor(disabledUntil.getTime() / DAY_MS);
      if (age === 0) expiredToday.push(testId);
      if (staleDays !== undefined && age > staleDays) stale.push(testId);
    }
  }

  return {
    suppressedCount,
    expiringThisWeek,
    reEnabledThisRun,
    quarantineDebtDays: Math.round(debtMs / (24 * 60 * 60 * 1000)),
    generatedAt: now.toISOString(),
    source: info?.source ?? null,
    tests,
    expiredToday,
    stale,
  };
}

function buildMarkdownSummary(report: QuarantineReport): string {
  const lines = [
    '## Skipper Quarantine Report',
    '',
    '| Metric | Value |',
    '|--------|-------|',
    `| Suppressed tests | ${report.suppressedCount} |`,
    `| Expiring this week | ${report.expiringThisWeek.length} |`,
    `| Re-enabled this run | ${report.reEnabledThisRun.length} |`,
    `| Quarantine-days debt | ${report.quarantineDebtDays} |`,
    '',
  ];

  if (report.source) {
    const warning = report.source === 'api' ? '' : '⚠️ ';
    lines.push(`${warning}Skip list source: \`${report.source}\``, '');
  }

  const described = (report.tests ?? []).filter((t) => t.owner || t.issue || t.reason);
  if (described.length > 0) {
    lines.push('### Quarantined', '');
    for (const t of described) {
      const extra = [t.owner, t.reason, t.issue].filter(Boolean).join(' · ');
      lines.push(`- \`${t.testId}\` until ${t.disabledUntil} · ${extra}`);
    }
    lines.push('');
  }

  if (report.stale?.length) {
    lines.push('### Stale', '');
    for (const id of report.stale) lines.push(`- \`${id}\``);
    lines.push('');
  }

  if (report.expiringThisWeek.length > 0) {
    lines.push('### Expiring this week', '');
    for (const id of report.expiringThisWeek) lines.push(`- \`${id}\``);
    lines.push('');
  }

  if (report.reEnabledThisRun.length > 0) {
    lines.push('### Re-enabled this run', '');
    for (const id of report.reEnabledThisRun) lines.push(`- \`${id}\``);
    lines.push('');
  }

  return lines.join('\n');
}

export function emitSummary(report: QuarantineReport): void {
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  const md = buildMarkdownSummary(report);
  if (summaryFile) {
    appendFileSync(summaryFile, md);
  } else {
    console.log(md);
  }
  writeFileSync('skipper-report.json', JSON.stringify(report, null, 2));
}
