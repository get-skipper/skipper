'use strict';

const fs = require('fs');
const path = require('path');

/** Sheets client for the maintenance scripts, from the usual Skipper credential variables. */
function sheetsClient(scope) {
  const { google } = require('googleapis');
  const token = process.env.SKIPPER_ACCESS_TOKEN;
  let auth;
  if (token) {
    auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: token });
  } else {
    const b64 = process.env.GOOGLE_CREDS_B64;
    const file =
      process.env.SKIPPER_CREDENTIALS_FILE ??
      path.resolve(__dirname, '..', 'service-account-skipper-bot.json');
    const credentials = JSON.parse(
      b64 ? Buffer.from(b64, 'base64').toString('utf8') : fs.readFileSync(file, 'utf8'),
    );
    auth = new google.auth.GoogleAuth({ credentials, scopes: [scope] });
  }
  return google.sheets({ version: 'v4', auth });
}

module.exports = { sheetsClient };
