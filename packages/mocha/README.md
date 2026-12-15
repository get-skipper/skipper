# @get-skipper/mocha

Skipper plugin for [Mocha](https://mochajs.org/) — enable/disable tests from a Google Spreadsheet. Works in serial and `--parallel` mode. Requires Mocha 9.2 or later.

## Installation

```bash
pnpm add -D @get-skipper/mocha
# or
npm install --save-dev @get-skipper/mocha
```

## Setup

Create a root hook plugin file:

```js
// skipper.mocha.js
const { createSkipperPlugin } = require('@get-skipper/mocha');

module.exports = createSkipperPlugin({
  spreadsheetId: process.env.SKIPPER_SPREADSHEET_ID,
  credentials: { credentialsBase64: process.env.GOOGLE_CREDS_B64 },
  // Or for local dev:
  // credentials: { credentialsFile: './service-account.json' },
});
```

and register it in `.mocharc.js`:

```js
module.exports = { require: ['./skipper.mocha.js'] };
```

No changes to test files are required. Tests with a future `disabledUntil` date are skipped (they show as pending).

## Test ID Format

```
{test file, relative to cwd} > {describe titles} > {test title}
```

Example: `test/auth.test.js > login > should log in with valid credentials`

Run Mocha from the project root so file paths match the spreadsheet.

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

Mocha's `mochaGlobalSetup` loads the sheet once in the main process and writes the result to a temp file shared with `--parallel` workers; a root `beforeEach` hook calls `this.skip()` for disabled tests and records every test ID; `mochaGlobalTeardown` emits the quarantine report and, in sync mode, syncs the sheet.

## License

MIT
