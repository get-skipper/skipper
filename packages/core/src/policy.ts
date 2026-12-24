export const DAY_MS = 24 * 60 * 60 * 1000;

/** A positive whole number from the environment, or undefined when unset or invalid. */
export function daysFromEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  if (/^[1-9]\d*$/.test(raw)) return Number(raw);
  console.warn(`[skipper] ${name} must be a positive whole number; ignoring "${raw}".`);
  return undefined;
}

/**
 * Applies SKIPPER_MAX_QUARANTINE_DAYS to the loaded skip list: warns about dates further
 * ahead than the limit, or throws when SKIPPER_MAX_QUARANTINE_FAIL is "true".
 * `entries` maps testId to the instant the test is enabled again (end of the last day).
 */
export function checkMaxQuarantine(entries: Record<string, string | null>, now = new Date()): void {
  const max = daysFromEnv('SKIPPER_MAX_QUARANTINE_DAYS');
  if (max === undefined) return;

  const today = Math.floor(now.getTime() / DAY_MS);
  const tooLong = Object.entries(entries)
    // The stored instant is midnight after the last disabled day.
    .filter(([, iso]) => iso && Date.parse(iso) / DAY_MS - 1 - today > max)
    .map(([testId]) => testId);
  if (tooLong.length === 0) return;

  const message =
    `[skipper] ${tooLong.length} test(s) disabled for more than ${max} days ` +
    `(SKIPPER_MAX_QUARANTINE_DAYS): ${tooLong.join(', ')}`;
  if (process.env.SKIPPER_MAX_QUARANTINE_FAIL === 'true') throw new Error(message);
  console.warn(message);
}
