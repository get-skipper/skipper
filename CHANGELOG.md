# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.7.0] - 2026-12-24

### Fixed

- An impossible `disabledUntil` date (such as `2026-02-29`) no longer rolls over to the following month: the row is reported as invalid and the test is not quarantined.

### Added

- **core**: the report shows where the skip list came from (`source`) (#18).
- **core**: optional `owner`, `issue` and `reason` columns, listed per test in the report (#19).
- **core**: `expiredToday` and `stale` (`SKIPPER_STALE_DAYS`) in the report, and `SKIPPER_MAX_QUARANTINE_DAYS` / `SKIPPER_MAX_QUARANTINE_FAIL` (#20).
- `scripts/notify-expiring.js`: Slack notice for quarantines about to end, grouped by owner (#22).
- `scripts/format-spreadsheet.js`: date validation and expiry colours for the `disabledUntil` column (#23).

### Changed

- **core**: Sheets reads are retried up to 3 times on 429, 500, 502, 503 and 504, honouring `Retry-After` and adding jitter; each retry is logged with `SKIPPER_DEBUG`. Writes are never retried (#13).

## [1.6.1] - 2026-12-23

### Security

- Refreshed `pnpm-lock.yaml` to patch the open Dependabot advisories in development
  and transitive dependencies. Published dependency ranges are unchanged.

## [1.6.0] - 2026-12-15

### Added

- **mocha**: new `@get-skipper/mocha` adapter (#38).
- **node-test**: new `@get-skipper/node-test` adapter for the Node.js test runner (#39).

## [1.5.0] - 2026-12-15

### Security

- **core**: read-only runs request the `spreadsheets.readonly` scope; the full `spreadsheets` scope is requested only when `SKIPPER_MODE=sync` (and always by `SheetsWriter`). A Viewer share is enough for read-only mode (#12).

### Added

- **core**: `SKIPPER_ACCESS_TOKEN` — a pre-issued OAuth access token (e.g. from GitHub OIDC + Workload Identity Federation) replaces the service-account key, so CI needs no stored credential. See the README (#16).

## [1.4.1] - 2026-12-15

### Fixed

- **core**: a malformed `disabledUntil` cell no longer makes the whole fetch fail (which disabled quarantine for the entire suite). The row is skipped with an always-printed warning naming row and sheet; valid rows still apply (#10).
- **core**: `.skipper-cache.json` is now keyed by spreadsheet, sheet and reference sheets; a cache for another configuration, or an old file without a key, is ignored (#11).
- **core**: `sync` re-reads the sheet right before writing and recomputes row indexes and ids to append, so a concurrent change no longer deletes the wrong row or duplicates one (#14). Run sync from a single job.

## [1.4.0] - 2026-11-09

### Added

- **core**: `SkipperResolver.initialize()` now returns where the skip list came from (`'api'`, `'cache'` or `'fail-open'`); the same value is available via `getSource()`. New exported type `SkipperLoadSource`.

### Fixed

- **playwright**: the `_skipperResolver` worker fixture now uses an object destructuring pattern as its first argument, which Playwright requires (#6).
- **playwright**: fixture and reporter now build the same testId, in the documented format `{relative file path} > {describe block(s)} > {test name}`, without the project name (#7). Rows previously written by `SKIPPER_MODE=sync` used a broken format that never matched; the next sync run treats them as orphans.
- **core**: cache and fail-open fallbacks now always print a warning (even without `SKIPPER_DEBUG`) including the underlying error (#8).
- All framework integrations log "Spreadsheet loaded" only when the spreadsheet was actually fetched from the API (#8).

## [1.3.0] - 2026-06-01

### Added

- **core**: quarantine debt report emitted after every run — surfaces suppressed test data via `GITHUB_STEP_SUMMARY` (fallback to stdout) and writes `skipper-report.json` as a run artifact. Report includes: suppressed count, tests expiring this week, re-enabled tests (expired quarantine), and total quarantine-days debt.
- All framework integrations (vitest, jest, playwright, cypress, nightwatch) now call `emitSummary()` at teardown time so the report is emitted on every run regardless of `SKIPPER_MODE`.

## [1.2.0] - 2026-04-09

### Fixed

- **core**: strict `YYYY-MM-DD` date parsing — non-padded formats (e.g. `2026-4-1`) now throw a descriptive error with the row number instead of silently producing an invalid date.
- **core**: dates are now interpreted as midnight UTC of the *next* day, so `disabledUntil: 2026-04-01` keeps the test disabled through the entire calendar day in UTC and re-enables at `2026-04-02T00:00:00Z`, regardless of the runner's local timezone.
- **ci**: add `@types/node` to Cypress devDependencies and build `core` before typechecking to fix CI typecheck failures.
- **lint**: allow underscore-prefixed unused arguments and fix empty object pattern lint errors.

## [1.1.0] - 2026-03-28

### Added

- `SKIPPER_FAIL_OPEN` env var (default `true`): when the Sheets API is unreachable and no valid cache exists, Skipper enables all tests instead of crashing. Set to `false` to restore the previous crash behaviour.
- `SKIPPER_CACHE_TTL` env var (default `300` seconds): Skipper writes a `.skipper-cache.json` file after each successful fetch and reads it as a fallback on API failure. Entries older than the TTL are ignored.
- `SKIPPER_SYNC_ALLOW_DELETE` env var (default `false`): in sync mode, orphaned rows (tests removed from the suite) are now only warned about by default. Set to `true` to delete them from the spreadsheet.

## [1.0.1] - 2026-03-26

### Added

- Full documentation for `sheetName`, `referenceSheets`, `testIdColumn`, `disabledUntilColumn`, and all other config options in the root README.

### Fixed

- Release script: keep `workspace:*` references in `package.json` and restore the lockfile after publishing, preventing broken installs on subsequent local runs.

## [1.0.0] - 2026-03-25

### Added

- Initial release of the Skipper monorepo.
- `@get-skipper/core`: Google Sheets client, resolver, writer, and cache helpers.
- `@get-skipper/playwright`, `@get-skipper/jest`, `@get-skipper/vitest`, `@get-skipper/cypress`, `@get-skipper/nightwatch`: framework-specific plugins.
- Read-only mode: skip tests whose `disabledUntil` date is in the future.
- Sync mode (`SKIPPER_MODE=sync`): reconcile the spreadsheet after a test run — append new tests, remove obsolete ones.
- `SKIPPER_DEBUG` env var for verbose logging.
- CI workflow for automated publishing to npm.

[Unreleased]: https://github.com/get-skipper/skipper/compare/v1.7.0...HEAD
[1.7.0]: https://github.com/get-skipper/skipper/compare/v1.6.1...v1.7.0
[1.4.1]: https://github.com/get-skipper/skipper/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/get-skipper/skipper/compare/v1.3.0...v1.4.0
[1.6.1]: https://github.com/get-skipper/skipper/compare/v1.6.0...v1.6.1
[1.3.0]: https://github.com/get-skipper/skipper/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/get-skipper/skipper/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/get-skipper/skipper/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/get-skipper/skipper/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/get-skipper/skipper/releases/tag/v1.0.0
