#!/usr/bin/env node
'use strict';
/*
 * Loads every page in Chromium with the ENFORCED production CSP (script-src 'self',
 * no 'unsafe-inline' for scripts) and fails on any CSP violation or uncaught error,
 * then exercises the controls that used to rely on inline handlers.
 *
 *   npm install --no-save playwright && npx playwright install chromium
 *   node tests/csp-enforced-smoke.cjs            (CHROME_PATH=/usr/bin/google-chrome to reuse a system Chrome)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const CSP = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; " +
  "script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'";
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.pdf': 'application/pdf' };

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const problems = [];
  const pages = fs.readdirSync(root).filter((f) => f.endsWith('.html')).sort();

  for (const name of pages) {
    const page = await browser.newPage();
    page.on('pageerror', (e) => problems.push(name + ': uncaught ' + e.message));
    page.on('console', (m) => {
      const t = m.text();
      if (/Content Security Policy|Refused to/i.test(t)) problems.push(name + ': CSP ' + t.slice(0, 160));
    });
    await page.goto(base + name, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    if (name !== '50x.html' && (await page.locator('header, .morth-header, nav').count()) === 0) problems.push(name + ': header not rendered');
    await page.close();
  }

  // Behaviour checks for controls that previously used inline handlers / javascript: URLs
  const t = async (name, fn) => { const p = await browser.newPage(); p.on('pageerror', (e) => problems.push(name + ': uncaught ' + e.message));
    await p.goto(base + name.split('#')[0], { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(400);
    try { await fn(p); } catch (e) { problems.push(name + ': ' + e.message); } await p.close(); };

  await t('index.html#font', async (p) => {
    const before = await p.evaluate(() => getComputedStyle(document.documentElement).fontSize);
    await p.locator('[data-action="font-size"][data-delta="1"]').first().click();
    await p.locator('[data-action="font-size"][data-delta="1"]').first().click(); // 14px base + 2 steps = 18px (browser default is 16px)
    const after = await p.evaluate(() => getComputedStyle(document.documentElement).fontSize);
    if (before === after) throw new Error('A+ did not change font size');
    await p.locator('[data-action="contrast"]').first().click();
    if (!(await p.evaluate(() => document.body.classList.contains('high-contrast')))) throw new Error('contrast toggle failed');
  });
  await t('contact-details.html#filter', async (p) => {
    await p.fill('#contactSearchInput', 'zzzzzz-no-match'); await p.keyboard.press('Shift');
    const shown = await p.evaluate(() => [...document.querySelectorAll('.contact-card-item')].filter((c) => c.style.display !== 'none').length);
    if (shown !== 0) throw new Error('search did not hide cards');
    await p.locator('[data-action="contact-category"][data-cat="hq"]').click();
    if (await p.evaluate(() => document.getElementById('sec-dto').style.display) !== 'none') throw new Error('category filter failed');
  });
  await t('road-signs.html#tabs', async (p) => {
    await p.locator('[data-action="sign-tab"][data-tab="cautionary"]').click();
    if (await p.evaluate(() => getComputedStyle(document.getElementById('pane-cautionary')).display) === 'none') throw new Error('tab did not open');
  });
  await t('acts-rules.html#search', async (p) => {
    await p.fill('#actsSearchInput', 'zzzzzz-no-match'); await p.keyboard.press('Shift');
    const shown = await p.evaluate(() => [...document.querySelectorAll('.act-card-item')].filter((c) => c.style.display !== 'none').length);
    if (shown !== 0) throw new Error('acts search did not hide cards');
  });
  await t('accessibility.html#legacy-font', async (p) => {
    await p.locator('[data-action="page-font"][data-px="16"]').click();
    if (await p.evaluate(() => document.querySelector('p').style.fontSize) !== '16px') throw new Error('legacy A+ failed');
  });

  await browser.close(); server.close();
  if (problems.length) { console.error('FAIL\n' + problems.join('\n')); process.exit(1); }
  console.log('PASS: ' + pages.length + ' pages loaded under enforced CSP with no violations; interactive controls work');
})();
