# @get-skipper/node-test

Skipper plugin for the Node.js built-in test runner (`node:test`) — enable/disable tests from a Google Spreadsheet. Requires Node.js 20.16 or later.

## Installation

```bash
pnpm add -D @get-skipper/node-test
# or
npm install --save-dev @get-skipper/node-test
```

## Setup

Create `skipper.config.js` (or `.cjs` / `.mjs`) in the project root:

```js
module.exports = {
  spreadsheetId: process.env.SKIPPER_SPREADSHEET_ID,
  credentials: { credentialsBase64: process.env.GOOGLE_CREDS_B64 },
  // Or for local dev:
  // credentials: { credentialsFile: './service-account.json' },
};
```

Then run your tests through the launcher instead of `node --test`:

```json
{ "scripts": { "test": "skipper-node-test" } }
```

Every argument is passed on to `node --test` (`skipper-node-test test/ --test-name-pattern=login`). With no config file, the launcher reads `SKIPPER_SPREADSHEET_ID` plus `SKIPPER_CREDENTIALS_FILE`, `GOOGLE_CREDS_B64` or `SKIPPER_ACCESS_TOKEN`, and optionally `SKIPPER_SHEET_NAME`. Use `--skipper-config <file>` for a config elsewhere.

No changes to test files are required. Tests with a future `disabledUntil` date are reported as skipped.

## Test ID Format

```
{test file, relative to cwd} > {describe titles} > {test title}
```

Example: `test/auth.test.js > login > should log in with valid credentials`

Run from the project root so file paths match the spreadsheet.

## Options

| Option | Default | Description |
|---|---|---|
| `sheetName` | first tab | Sheet tab to read/write |
| `referenceSheets` | `[]` | Additional tabs to read (read-only) |
| `testIdColumn` | `"testId"` | Column header for the test ID |
| `disabledUntilColumn` | `"disabledUntil"` | Column header for the disable date |

See the [root README](../../README.md) for the full configuration reference.

## Modes

- **`read-only`** (default): reads the spreadsheet, skips disabled tests. No writes.
- **`sync`** (`SKIPPER_MODE=sync`): same as read-only + reconciles the spreadsheet after the run.

## How it works

`node --test` runs every file in its own process and (before Node 24) has no global setup, and `t.skip()` inside a `beforeEach` hook does not stop the test body. So the launcher loads the sheet once, writes it to a temp file, and starts `node --test` with a preload that wraps `test` and `it`: a disabled test is skipped with `t.skip()` before its body runs. Each process writes the test IDs it saw to the temp dir, and the launcher reports and syncs when the run ends. The exit code is the one of `node --test`.

## Limitations

- Only `test()` and `it()` are gated. `it.only`, `it.skip`, `it.todo` and subtests created with `t.test()` are not.
- The test ID is split on ` > `, so a test title that contains ` > ` will not match its row.
- `describe()` / `suite()` hooks (`before`, `after`) still run when all their tests are skipped.

## License

MIT
