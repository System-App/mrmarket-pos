// Development helper: drives the app in Chrome and saves screenshots.
// Usage: node scripts/shoot.mjs <scenario> [width] [height]
import { chromium } from '@playwright/test';

const scenario = process.argv[2] ?? 'setup';
const width = Number(process.argv[3] ?? 1366);
const height = Number(process.argv[4] ?? 768);
const base = process.env.BASE ?? 'http://localhost:4173/mrmarket-pos/';
const out = process.env.OUT ?? '/tmp/shots';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const context = await browser.newContext({ viewport: { width, height }, locale: 'en-US', timezoneId: 'Asia/Baghdad' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()));

async function shot(name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${out}/${scenario}-${name}.png` });
}

async function pin(p) {
  for (const d of p) {
    await page.keyboard.press(d);
    await page.waitForTimeout(120); // slower than a scanner
  }
}

async function scan(code) {
  for (const ch of code) await page.keyboard.press(/\d/.test(ch) ? `Digit${ch}` : ch, { delay: 0 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
}

try {
  await page.goto(base);
  await page.waitForTimeout(800);
  await shot('01-welcome');
  if (scenario === 'setup' || scenario === 'sale') {
    await page.getByText('دامەزراندنی سیستەمی نوێ').click();
    await page.locator('input').nth(3).fill('کاک ئازاد');
    await shot('02-market');
    await page.getByRole('button', { name: 'دواتر' }).click();
    await pin('4826');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await pin('4826');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    await shot('03-hours');
    await page.getByRole('button', { name: 'دواتر' }).click();
    await shot('04-backup');
    await page.getByRole('button', { name: /ئێستا نا/ }).click();
    await page.waitForTimeout(1500);
    await shot('05-key');
    await page.locator('input[type=checkbox]').check();
    await page.getByRole('button', { name: 'دەستپێکردنی سیستەمەکە' }).click();
    await page.waitForTimeout(800);
    await shot('06-login');
    await pin('4826');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1200);
    await shot('07-shift-gate');
  }
  if (scenario === 'sale') {
    await page.locator('input').first().fill('50000');
    await page.getByRole('button', { name: 'کردنەوەی شەفت' }).click();
    await page.waitForTimeout(800);
    await shot('08-empty-sale');
    // Unknown barcode -> add product flow
    await scan('4006381333931');
    await shot('09-unknown');
    await page.getByRole('button', { name: /زیادکردنی ئەم کاڵایە/ }).click();
    await page.waitForTimeout(400);
    await page.locator('input[data-autofocus]').fill('چیپسی لەیز گەورە');
    await page.locator('.dialog input.num').first().fill('1500');
    await shot('10-editor');
    await page.getByRole('button', { name: /پاشەکەوت/ }).click();
    await page.waitForTimeout(800);
    await scan('4006381333931');
    await scan('4006381333931');
    await shot('11-cart');
    await page.keyboard.press('F12');
    await page.waitForTimeout(400);
    await shot('12-pay');
    await page.locator('.cash-btns button').nth(1).click();
    await page.getByRole('button', { name: /تەواوکردنی فرۆشتن/ }).click();
    await page.waitForTimeout(800);
    await shot('13-done');
  }
} catch (e) {
  errors.push('script: ' + e.message);
  await shot('zz-error');
} finally {
  console.log(errors.length ? errors.join('\n') : 'no errors');
  await browser.close();
}
