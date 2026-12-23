import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startSyntheticService } from './synthetic-service.js';

const FILES = Number(process.env.STORAGI_BULK_FILES || 300);

test(
  'Chromium deletes every pending file when the page reloads, closes or closes just after the grace, past its 256-request limit',
  { timeout: 120_000 },
  async () => {
    const { app, origin, signIn, close } = await startSyntheticService({
      budgetBytes: 1000,
      diskReserveBytes: 1,
      freeBytes: () => 1e9,
    });
    let browser: any;
    try {
      const { chromium } = await import(
        pathToFileURL(
          process.env.PLAYWRIGHT_MODULE ||
            `${homedir()}/.cache/storagi/browser-harness/node_modules/playwright-core/index.mjs`,
        ).href
      );
      browser = await chromium.launch({
        executablePath:
          process.env.CHROME_EXECUTABLE ||
          `${homedir()}/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome`,
        args: ['--no-sandbox'],
        headless: true,
      });
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
      });
      await context.addCookies([(await signIn()).cookie]);
      for (const leave of ['close', 'reload', 'late close'] as const) {
        for (let i = 0; i < FILES; i++) {
          const id = randomUUID();
          app.storage.reserve(id, `synthetic-${i}.txt`, 0);
          await writeFile(path.join(app.storage.filesDir, id), '');
          app.storage.complete(id);
        }
        const sent: string[] = [];
        const count = (request: { method?: string; url?: string }) => {
          if (
            request.method === 'DELETE' ||
            request.url === '/api/files/delete'
          )
            sent.push(`${request.method} ${request.url}`);
        };
        const page = await context.newPage();
        await page.goto(origin);
        await page.locator('#groups .row').first().waitFor();
        await page.locator('#select-all').click();
        await page.locator('#sel-delete').click();
        await page.locator('#notice button').waitFor();
        assert.equal(app.storage.rows().length, FILES, 'still in the grace');
        app.server.on('request', count);
        if (leave === 'late close') {
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.emulateNetworkConditions', {
            offline: false,
            latency: 150,
            downloadThroughput: -1,
            uploadThroughput: -1,
          });
          while (!sent.length) await page.waitForTimeout(20);
        }
        if (leave === 'reload') await page.reload();
        else await page.close({ runBeforeUnload: true });
        for (let i = 0; i < 100 && app.storage.rows().length; i++)
          await new Promise((resolve) => setTimeout(resolve, 100));
        app.server.off('request', count);
        assert.equal(
          app.storage.rows().length,
          0,
          `${leave}: files left on the shelf after ${sent.length} requests`,
        );
        assert.deepEqual(sent, ['POST /api/files/delete'], leave);
        if (leave === 'reload') await page.close();
      }
    } finally {
      await browser?.close();
      await close();
    }
  },
);
