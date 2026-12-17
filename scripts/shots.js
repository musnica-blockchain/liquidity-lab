import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PORT = 4398;
const BASE = `http://localhost:${PORT}`;
const out = process.argv[2] || 'screenshots';
mkdirSync(out, { recursive: true });

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  for (const d of readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort().reverse()) {
    const exe = join(cache, d, 'chrome-linux64', 'chrome');
    if (existsSync(exe)) return exe;
  }
  return undefined;
}

const server = spawn(process.execPath, ['scripts/serve.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {}
  await new Promise(r => setTimeout(r, 100));
}
const exe = chromePath();
const browser = await chromium.launch(exe ? { executablePath: exe } : {});

async function round(page, plan, until) {
  await page.click('#startBtn');
  let t = 0;
  for (const [at, action] of plan) {
    await page.clock.runFor(at - t);
    t = at;
    await action(page);
  }
  if (until > t) await page.clock.runFor(until - t);
}

const sell = share => async page => {
  await page.click(`[data-share="${share}"]`);
  await page.click('#sellBtn');
};

const desk = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
await desk.clock.install();
await desk.goto(BASE);
await desk.clock.runFor(4000);
await desk.screenshot({ path: join(out, '1-home.png') });
await desk.setViewportSize({ width: 1200, height: 630 });
await desk.screenshot({ path: join(out, 'og-raw.png') });
await desk.setViewportSize({ width: 1280, height: 800 });

await desk.goto(`${BASE}/#m=2-2026`);
await desk.screenshot({ path: join(out, '2-brief.png') });
await round(desk, [[1200, sell(0.25)], [7000, sell(0.25)], [13500, sell(0.25)], [20000, sell(0.25)], [20900, async () => {}]], 21000);
await desk.screenshot({ path: join(out, '3-play-small-coin.png') });

await desk.goto(`${BASE}/`);
await desk.goto(`${BASE}/#m=3-2026`);
await desk.reload();
await round(desk, [[1000, sell(0.5)], [6000, sell(0.5)], [12000, sell(0.25)]], 13500);
await desk.screenshot({ path: join(out, '4-play-memecoin-bot.png') });
await desk.clock.runFor(50000);
await desk.locator('#result').waitFor({ state: 'visible' });
await desk.evaluate(() => window.scrollTo(0, 0));
await desk.screenshot({ path: join(out, '5-result.png') });
await desk.click('#maths summary');
await desk.locator('#maths').scrollIntoViewIfNeeded();
await desk.screenshot({ path: join(out, '6-maths.png') });

const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.clock.install();
await phone.goto(`${BASE}/#m=3-77`);
await phone.click('#startBtn');
await phone.clock.runFor(1000);
await phone.click('[data-slip="0.01"]');
await phone.click('[data-share="0.1"]');
await phone.click('#sellBtn');
await phone.clock.runFor(5000);
await phone.click('#sellBtn');
await phone.clock.runFor(5000);
await phone.click('#sellBtn');
await phone.clock.runFor(2500);
await phone.evaluate(() => window.scrollTo(0, 0));
await phone.screenshot({ path: join(out, '7-phone.png') });

await browser.close();
server.kill();
console.log('saved to', out);
