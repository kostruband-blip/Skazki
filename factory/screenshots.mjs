#!/usr/bin/env node
// Скриншоты собранного приложения через Playwright: главный экран, задание, награда.
// Требует установленного playwright и браузера chromium (в CI: npx playwright install --with-deps chromium).
// Использование: node factory/screenshots.mjs --app apps/<slug>
import { existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appIdx = process.argv.indexOf('--app');
const appDir = appIdx >= 0 ? join(root, process.argv[appIdx + 1]) : null;
if (!appDir || !existsSync(join(appDir, 'app.json'))) { console.error('usage: screenshots.mjs --app apps/<slug>'); process.exit(2); }

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('SKIP: playwright не установлен (в CI: npm i playwright && npx playwright install --with-deps chromium)');
  process.exit(0);
}

const slug = JSON.parse((await import('node:fs')).readFileSync(join(appDir, 'app.json'), 'utf8')).slug;
const outDir = join(appDir, 'public', 'images', slug, 'screenshots');
mkdirSync(outDir, { recursive: true });
const port = 3311;
const server = spawn('npx', ['next', 'start', '-p', String(port)], { cwd: appDir, stdio: 'ignore', detached: true });
const base = `http://127.0.0.1:${port}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;
try {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(base); if (r.ok) break; } catch { /* не поднялся */ }
    await wait(500);
  }
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.screenshot({ path: join(outDir, '01-main.png') });
  // экран задания: кнопка «Начать»
  await page.getByRole('button', { name: /Начать|Почати|Start/ }).first().click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(outDir, '02-task.png') });
  // экран награды: пройти бесплатные уровни («Дальше» → «Финиш!»)
  for (let i = 0; i < 5; i++) {
    const btn = page.getByRole('button', { name: /Финиш|Дальше|Next|Finish/ }).last();
    if (!(await btn.count())) break;
    await btn.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(400);
    if (await page.locator('.ak-diploma').count()) break;
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(outDir, '03-reward.png') });
  console.log(`скриншоты: ${outDir}`);
} catch (e) {
  console.error('FAIL: ' + e.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  try { process.kill(-server.pid); } catch { /* уже убит */ }
}
