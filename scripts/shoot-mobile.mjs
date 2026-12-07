// Development helper: phone app screenshots in an iPhone-sized Chrome window.
import { chromium } from '@playwright/test';
const base = process.env.BASE ?? 'http://localhost:4173/mrmarket-pos/';
const out = process.env.OUT ?? '/tmp/shots';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const errors = [];
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme, locale: 'en-US', timezoneId: 'Asia/Baghdad' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));
  await page.goto(base + 'm/');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/m-${scheme}-00-connect.png` });
  await page.goto(base + 'm/?demo=1');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/m-${scheme}-01-today.png` });
  await page.screenshot({ path: `${out}/m-${scheme}-01b-today-full.png`, fullPage: true });
  const tabs = ['ڕۆژەکان', 'قەرز', 'کۆگا', 'زیاتر'];
  for (let i = 0; i < tabs.length; i++) {
    await page.locator('.m-tabs button', { hasText: tabs[i] }).click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/m-${scheme}-0${i + 2}-${i}.png` });
  }
  await ctx.close();
}
console.log(errors.length ? errors.join('\n') : 'no errors');
await browser.close();
