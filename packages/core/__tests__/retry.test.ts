import * as http from 'http';
import type { AddressInfo } from 'net';
import { google } from 'googleapis';
import { SheetsClient } from '../src/client';
import { retryDelayMs } from '../src/retry';

describe('retry', () => {
  it('honours Retry-After, else backs off exponentially with jitter', () => {
    expect(retryDelayMs(0, '2')).toBe(2000);
    expect(retryDelayMs(0, '3600')).toBe(60000);
    expect(retryDelayMs(0, undefined, () => 0)).toBe(500);
    expect(retryDelayMs(2, 'soon', () => 0.5)).toBe(3000);
  });

  it('retries a read that answers 429 twice, and never a write', async () => {
    const calls: string[] = [];
    let failures = 2;
    const server = http.createServer((req, res) => {
      calls.push(req.method!);
      res.setHeader('content-type', 'application/json');
      if (req.method === 'POST' || failures-- > 0) {
        res.writeHead(429, { 'retry-after': '0.01' });
        res.end('{}');
      } else if (req.url!.includes('/values/')) {
        res.end(JSON.stringify({ values: [['testId'], ['a']] }));
      } else {
        res.end(JSON.stringify({ sheets: [{ properties: { title: 'main', sheetId: 0 } }] }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const previousToken = process.env.SKIPPER_ACCESS_TOKEN;
    process.env.SKIPPER_ACCESS_TOKEN = 'token';
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // Send every API request to the local server (gaxios keeps its retry handling).
    google.options({
      adapter: (options, defaultAdapter) => {
        const url = new URL(String(options.url));
        options.url = local + url.pathname + url.search;
        return defaultAdapter(options);
      },
    });

    try {
      const client = new SheetsClient({ spreadsheetId: 'id', credentials: { credentialsBase64: '' } });
      const { entries, sheets } = await client.fetchAll();
      expect(entries.map((e) => e.testId)).toEqual(['a']);
      expect(calls).toEqual(['GET', 'GET', 'GET', 'GET']);

      calls.length = 0;
      await expect(
        sheets.spreadsheets.batchUpdate({ spreadsheetId: 'id', requestBody: { requests: [] } }),
      ).rejects.toThrow();
      expect(calls).toEqual(['POST']);
    } finally {
      google.options({});
      if (previousToken === undefined) delete process.env.SKIPPER_ACCESS_TOKEN;
      else process.env.SKIPPER_ACCESS_TOKEN = previousToken;
      server.close();
    }
  });
});
