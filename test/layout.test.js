import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PORT = 4399;
const BASE = `http://localhost:${PORT}`;
let server;
let browser;

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  const dirs = readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort().reverse();
  for (const d of dirs) {
    const exe = join(cache, d, 'chrome-linux64', 'chrome');
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

before(async () => {
  server = spawn(process.execPath, ['scripts/serve.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) break;
    } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  const executablePath = chromePath();
  browser = await chromium.launch(executablePath ? { executablePath } : {});
});

after(async () => {
  await browser?.close();
  server?.kill();
});

async function noSideScroll(page, where) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(over <= 1, `${where}: page is ${over}px wider than the screen`);
}

for (const width of [360, 390, 768, 1024, 1280, 1920]) {
  test(`plays a full round without errors at ${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: width < 700 ? 780 : 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await page.clock.install();
    await page.goto(`${BASE}/#m=3-1234`);
    await noSideScroll(page, 'briefing');
    await page.click('#startBtn');
    await page.click('[data-slip="0.01"]');
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Space');
      await page.clock.runFor(6000);
    }
    await noSideScroll(page, 'game');
    const sell = await page.locator('#sellBtn').boundingBox();
    assert.ok(sell && sell.width > 120 && sell.x >= 0 && sell.x + sell.width <= width, 'sell button fits');
    await page.clock.runFor(40000);
    await page.locator('#result').waitFor({ state: 'visible' });
    await noSideScroll(page, 'result');
    const kept = await page.textContent('#resultTitle');
    assert.match(kept, /You kept \$\d/);
    assert.ok((await page.locator('#lessons li').count()) >= 1);
    await page.click('[data-go="home"]');
    await noSideScroll(page, 'home');
    assert.deepEqual(errors, []);
    await page.close();
  });
}
