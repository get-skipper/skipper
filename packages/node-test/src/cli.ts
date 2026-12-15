#!/usr/bin/env node
/**
 * skipper-node-test [--skipper-config <file>] [node --test arguments...]
 *
 * Config: `skipper.config.{js,cjs,mjs}` in the cwd (default export or module.exports is a
 * SkipperConfig), or env vars SKIPPER_SPREADSHEET_ID + one of SKIPPER_CREDENTIALS_FILE /
 * GOOGLE_CREDS_B64, and optionally SKIPPER_SHEET_NAME.
 */
import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { SkipperConfig } from '@get-skipper/core';
import { runWithSkipper } from './index';

async function loadConfig(args: string[]): Promise<SkipperConfig> {
  const i = args.indexOf('--skipper-config');
  const explicit = i >= 0 ? args.splice(i, 2)[1] : undefined;
  const file = explicit
    ? path.resolve(explicit)
    : ['skipper.config.js', 'skipper.config.cjs', 'skipper.config.mjs']
        .map((f) => path.resolve(f))
        .find((f) => fs.existsSync(f));

  if (file) {
    const mod = (await import(pathToFileURL(file).href)) as { default?: unknown };
    return (mod.default ?? mod) as SkipperConfig;
  }

  const spreadsheetId = process.env.SKIPPER_SPREADSHEET_ID;
  const credentialsFile = process.env.SKIPPER_CREDENTIALS_FILE;
  const credentialsBase64 = process.env.GOOGLE_CREDS_B64 ?? '';
  if (
    !spreadsheetId ||
    !(credentialsFile || credentialsBase64 || process.env.SKIPPER_ACCESS_TOKEN)
  ) {
    throw new Error(
      'No Skipper config: add skipper.config.js or set SKIPPER_SPREADSHEET_ID and credentials.',
    );
  }
  return {
    spreadsheetId,
    credentials: credentialsFile ? { credentialsFile } : { credentialsBase64 },
    sheetName: process.env.SKIPPER_SHEET_NAME || undefined,
  };
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const config = await loadConfig(args);
  return runWithSkipper(
    config,
    args,
    path.join(__dirname, 'register.js'),
    (nodeArgs, env) =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, nodeArgs, { stdio: 'inherit', env });
        child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
      }),
  );
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`[skipper] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
