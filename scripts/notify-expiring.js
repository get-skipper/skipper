#!/usr/bin/env node
/**
 * Posts the quarantines that end within the next days to a Slack incoming webhook,
 * grouped by the optional `owner` column. Read-only; sends nothing when nothing expires.
 *
 *   SKIPPER_SPREADSHEET_ID=<id> SLACK_WEBHOOK_URL=<url> node scripts/notify-expiring.js
 *
 * Without SLACK_WEBHOOK_URL the message is only printed. Optional: SKIPPER_SHEET_NAME
 * (default: first tab), SKIPPER_NOTIFY_DAYS (default: 7) and the credential variables.
 */

'use strict';

const { sheetsClient } = require('./sheets-client');

const DAY_MS = 24 * 60 * 60 * 1000;

// Test ids and owners are spreadsheet input: without this, `<!channel>` would ping everyone.
const escapeSlack = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * @param rows sheet values, header first
 * @param today `YYYY-MM-DD` (UTC)
 * @returns the message, or null when no quarantine ends between today and today + days
 */
function buildMessage(rows, today, days) {
  const header = (rows[0] ?? []).map((h) => String(h).trim());
  const [id, until, owner] = ['testId', 'disabledUntil', 'owner'].map((c) => header.indexOf(c));
  if (id === -1 || until === -1) throw new Error('Columns "testId" and "disabledUntil" are required.');

  const last = new Date(Date.parse(today) + days * DAY_MS).toISOString().slice(0, 10);
  const byOwner = new Map();
  for (const row of rows.slice(1)) {
    const testId = String(row[id] ?? '').trim();
    const date = String(row[until] ?? '').trim();
    if (!testId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > last) continue;
    const who = (owner === -1 ? '' : String(row[owner] ?? '').trim()) || 'No owner';
    byOwner.set(who, [...(byOwner.get(who) ?? []), { testId, date }]);
  }
  if (byOwner.size === 0) return null;

  const lines = [`*Skipper: quarantines ending by ${last}*`];
  for (const [who, tests] of [...byOwner].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push('', `*${escapeSlack(who)}*`);
    for (const { testId, date } of tests.sort((a, b) => a.date.localeCompare(b.date))) {
      lines.push(`• ${date} — ${escapeSlack(testId)}`);
    }
  }
  return lines.join('\n');
}

async function main() {
  const spreadsheetId = process.env.SKIPPER_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error('Set SKIPPER_SPREADSHEET_ID.');
  const days = Number(process.env.SKIPPER_NOTIFY_DAYS || 7);
  if (!Number.isInteger(days) || days < 0) throw new Error('SKIPPER_NOTIFY_DAYS must be a number.');

  const sheets = sheetsClient('https://www.googleapis.com/auth/spreadsheets.readonly');
  let title = process.env.SKIPPER_SHEET_NAME;
  if (!title) {
    const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: 'sheets(properties(title))' });
    title = meta.data.sheets[0].properties.title;
  }
  const range = `'${title.replace(/'/g, "''")}'`;
  const response = await sheets.spreadsheets.values.get({ spreadsheetId, range });

  const today = new Date().toISOString().slice(0, 10);
  const text = buildMessage(response.data.values ?? [], today, days);
  if (!text) return console.log('Nothing expires soon.');

  const webhook = process.env.SLACK_WEBHOOK_URL;
  if (!webhook) return console.log(text);
  const posted = await fetch(webhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  // The webhook URL is a secret: report the status only.
  if (!posted.ok) throw new Error(`Slack answered HTTP ${posted.status}.`);
}

module.exports = { buildMessage };

if (require.main === module) {
  main().catch((err) => {
    console.error('Error:', err.message ?? err);
    process.exit(1);
  });
}
