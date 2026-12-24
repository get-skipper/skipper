#!/usr/bin/env node
/**
 * Adds date validation and expiry colours to the `disabledUntil` column of an
 * existing Skipper sheet. Safe to run again: it replaces its own rules.
 *
 *   SKIPPER_SPREADSHEET_ID=<id> node scripts/format-spreadsheet.js
 *
 * Optional: SKIPPER_SHEET_NAME (default: first tab), SKIPPER_CREDENTIALS_FILE or
 * GOOGLE_CREDS_B64 (default: ./service-account-skipper-bot.json). Needs Editor access.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// NUMBER_BETWEEN on date serials: no relative-date types or locale-dependent separators.
const RULES = [
  { from: '1', to: '=TODAY()-1', color: { red: 0.96, green: 0.78, blue: 0.76 } }, // expired
  { from: '=TODAY()', to: '=TODAY()+7', color: { red: 1, green: 0.9, blue: 0.6 } }, // expiring
];

const isOurs = (rule) =>
  RULES.some(({ from, to }) => {
    const values = rule.booleanRule?.condition?.values ?? [];
    return values[0]?.userEnteredValue === from && values[1]?.userEnteredValue === to;
  });

/**
 * @param sheet `{ properties: { sheetId }, conditionalFormats }` from `spreadsheets.get`
 * @param header first row of the tab
 */
function buildFormatRequests(sheet, header) {
  const column = header.map((h) => String(h).trim()).indexOf('disabledUntil');
  if (column === -1) throw new Error('Column "disabledUntil" not found in the header row.');

  const { sheetId } = sheet.properties;
  const range = { sheetId, startRowIndex: 1, startColumnIndex: column, endColumnIndex: column + 1 };

  const removeOld = (sheet.conditionalFormats ?? [])
    .map((rule, index) => (isOurs(rule) ? { deleteConditionalFormatRule: { sheetId, index } } : null))
    .filter(Boolean)
    .reverse(); // highest index first, so the others do not shift

  return [
    ...removeOld,
    {
      // Typed dates are shown, and read by Skipper, as YYYY-MM-DD.
      repeatCell: {
        range,
        cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } },
        fields: 'userEnteredFormat.numberFormat',
      },
    },
    {
      setDataValidation: {
        range,
        rule: {
          condition: { type: 'DATE_IS_VALID' },
          inputMessage: 'Date as YYYY-MM-DD: the test is skipped through that day (UTC).',
          strict: true,
        },
      },
    },
    ...RULES.map(({ from, to, color }, index) => ({
      addConditionalFormatRule: {
        index,
        rule: {
          ranges: [range],
          booleanRule: {
            condition: {
              type: 'NUMBER_BETWEEN',
              values: [{ userEnteredValue: from }, { userEnteredValue: to }],
            },
            format: { backgroundColor: color },
          },
        },
      },
    })),
  ];
}

async function formatSheet(sheets, spreadsheetId, sheetName) {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(sheetId,title),conditionalFormats)',
  });
  const sheet = sheetName
    ? meta.data.sheets.find((s) => s.properties.title === sheetName)
    : meta.data.sheets[0];
  if (!sheet) throw new Error(`Sheet "${sheetName}" not found.`);

  const title = `'${sheet.properties.title.replace(/'/g, "''")}'`;
  const header = await sheets.spreadsheets.values.get({ spreadsheetId, range: `${title}!1:1` });
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: { requests: buildFormatRequests(sheet, header.data.values?.[0] ?? []) },
  });
}

async function main() {
  const { google } = require('googleapis');
  const spreadsheetId = process.env.SKIPPER_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Set SKIPPER_SPREADSHEET_ID.');

  const b64 = process.env.GOOGLE_CREDS_B64;
  const file =
    process.env.SKIPPER_CREDENTIALS_FILE ??
    path.resolve(__dirname, '..', 'service-account-skipper-bot.json');
  const credentials = JSON.parse(
    b64 ? Buffer.from(b64, 'base64').toString('utf8') : fs.readFileSync(file, 'utf8'),
  );
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  await formatSheet(
    google.sheets({ version: 'v4', auth }),
    spreadsheetId,
    process.env.SKIPPER_SHEET_NAME,
  );
  console.log('✓ disabledUntil now validates dates and highlights expired / expiring rows.');
}

module.exports = { buildFormatRequests, formatSheet };

if (require.main === module) {
  main().catch((err) => {
    console.error('Error:', err.message ?? err);
    process.exit(1);
  });
}
