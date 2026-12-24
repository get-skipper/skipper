import { log } from './logger';

const ATTEMPTS = 4;

/** Delay before retry number `retry` (from 0): `Retry-After` when given, else 0.5s, 1s, 2s plus jitter. */
export function retryDelayMs(retry: number, retryAfter?: string, random = Math.random): number {
  // shortcut: only the delta-seconds form of Retry-After; the date form falls back to backoff.
  const seconds = Number(retryAfter);
  if (seconds > 0) return Math.min(seconds, 60) * 1000;
  return 500 * 2 ** retry * (1 + random());
}

/**
 * Retry settings for googleapis' built-in (gaxios) retry. Only reads are retried:
 * `append` and `batchUpdate` are POSTs, and repeating one could duplicate or delete rows.
 */
export const retryConfig = {
  retry: ATTEMPTS - 1,
  httpMethodsToRetry: ['GET'],
  statusCodesToRetry: [
    [429, 429],
    [500, 500],
    [502, 504],
  ],
  retryBackoff: (err: {
    response?: { status?: number; headers?: Record<string, string> };
    config: { retryConfig?: { currentRetryAttempt?: number } };
  }): Promise<void> => {
    // gaxios has already counted this attempt, so the first retry reads 1.
    const retry = (err.config.retryConfig?.currentRetryAttempt ?? 1) - 1;
    const delay = retryDelayMs(retry, err.response?.headers?.['retry-after']);
    log(
      `[skipper] Sheets API returned ${err.response?.status ?? 'no response'}; ` +
        `retry ${retry + 1}/${ATTEMPTS - 1} in ${Math.round(delay)}ms`,
    );
    return new Promise((resolve) => setTimeout(resolve, delay));
  },
};
