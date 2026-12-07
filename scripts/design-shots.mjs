// Development helper for design reviews: builds a believable demo market once
// (products, customers, two days of sales) in a throw-away Chrome profile, then
// photographs the main screens at a given size.
//
// Usage (with `npx vite --port 5173` running):
//   node scripts/design-shots.mjs [width] [height] [scenes...]
//   THEME=dark node scripts/design-shots.mjs 1366 768 sale dashboard
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:5173/mrmarket-pos/';
const WORK = process.env.WORK ?? '/tmp/mrm-design';
const OUT = process.env.OUT ?? join(WORK, 'shots');
const W = Number(process.argv[2] ?? 1366);
const H = Number(process.argv[3] ?? 768);
const only = process.argv.slice(4);
const THEME = process.env.THEME ?? 'light';
const PIN = '4826';
const NOW = new Date(2026, 11, 7, 11, 40); // Monday, late morning

if (process.env.FRESH) rmSync(WORK, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const seeded = existsSync(join(WORK, 'seeded'));

const ctx = await chromium.launchPersistentContext(join(WORK, 'profile'), {
  executablePath: '/usr/bin/google-chrome',
  viewport: { width: W, height: H },
  locale: 'en-US',
  timezoneId: 'Asia/Baghdad',
});
await ctx.clock.setFixedTime(NOW);
const page = ctx.pages()[0] ?? (await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const wait = (ms) => page.waitForTimeout(ms);

async function keys(text, gap = 90) {
  for (const ch of text) {
    await page.keyboard.press(ch);
    await wait(gap);
  }
}
async function scan(code) {
  for (const ch of code) await page.keyboard.press(/\d/.test(ch) ? `Digit${ch}` : ch);
  await page.keyboard.press('Enter');
  await wait(350);
}
async function go(hash) {
  await page.evaluate((h) => (location.hash = h), hash);
  await wait(600);
}
async function shot(name) {
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await page.mouse.move(2, H - 2);
  await wait(350);
  await page.screenshot({ path: join(OUT, `${W}x${H}-${THEME}-${name}.png`) });
}
async function login() {
  await wait(600);
  if (await page.locator('.login').count()) {
    const tiles = page.locator('.user-tile');
    if ((await tiles.count()) > 1) await tiles.first().click();
    await keys(PIN);
    await page.keyboard.press('Enter');
    await wait(900);
  }
}

await page.goto(BASE);
await wait(900);

if (!seeded) {
  if (only.includes('welcome')) await shot('welcome');
  await page.getByText('دامەزراندنی سیستەمی نوێ').click();
  await page.locator('input').nth(3).fill('کاک ئازاد');
  await page.getByRole('button', { name: 'دواتر' }).click();
  await wait(300);
  await keys(PIN);
  await page.keyboard.press('Enter');
  await wait(300);
  await keys(PIN);
  await page.keyboard.press('Enter');
  await wait(300);
  await page.getByRole('button', { name: 'دواتر' }).click();
  await page.getByRole('button', { name: /ئێستا نا/ }).click();
  await wait(1200);
  await page.locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: 'دەستپێکردنی سیستەمەکە' }).click();
  await wait(800);

  // Fill the market through the app's own data layer.
  await page.evaluate(
    async ({ base, now }) => {
      const { db } = await import(base + 'src/db/db.ts');
      const { createProduct } = await import(base + 'src/db/products.ts');
      const { createCustomer } = await import(base + 'src/db/customers.ts');
      const { openShift, closeShift } = await import(base + 'src/db/shifts.ts');
      const { completeSale } = await import(base + 'src/db/sales.ts');
      const { createUser } = await import(base + 'src/db/users.ts');
      const settings = (await db.meta.get('settings')).value;
      const manager = (await db.users.toArray())[0];
      const actor = { id: manager.id, name: manager.name };
      const cats = Object.fromEntries((await db.categories.toArray()).map((c) => [c.name, c.id]));
      let seq = 1;
      const P = async (name, cat, price, cost, opts = {}) => {
        const ean = (body) => body + ((10 - ([...body].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10);
        const code = opts.code === null ? [] : [{ code: opts.code ?? ean(`62610020${String(seq++).padStart(4, '0')}`), packSize: 1, packPrice: null }];
        return createProduct(
          {
            name,
            categoryId: cats[cat] ?? null,
            price,
            cost,
            unit: opts.kg ? 'kg' : 'pc',
            minStockMilli: (opts.min ?? 0) * 1000,
            expiry: opts.expiry ?? null,
            quick: !!opts.quick,
            icon: opts.icon ?? null,
            color: null,
            image: null,
            active: true,
          },
          code,
          opts.stock === undefined ? 40000 : opts.stock === null ? null : opts.stock * 1000,
          actor,
        );
      };
      const products = [
        await P('پیپسی 330ml', 'خواردنەوە', 750, 520, { code: '6261001001005', stock: 48, min: 12 }),
        await P('کۆکاکۆلا 1.25L', 'خواردنەوە', 1500, 1100, { stock: 24 }),
        await P('ئاوی ژیان 500ml', 'خواردنەوە', 250, 150, { stock: 120 }),
        await P('ڕێدبوڵ', 'خواردنەوە', 2000, 1500, { stock: 6, min: 8 }),
        await P('چیپسی لەیز گەورە', 'چیپس و سووکەخۆراک', 1500, 1100, { code: '6261001002002', stock: 30 }),
        await P('کیتکات', 'چیپس و سووکەخۆراک', 1000, 700, { stock: 3, min: 10 }),
        await P('بیسکیتی شاهیانە', 'کێک و شیرینی', 500, 330, { stock: 60 }),
        await P('شیری کاڵە 1L', 'شیرەمەنی', 1500, 1150, { code: '6261001003009', stock: 20, expiry: '2026-12-10' }),
        await P('ماستی ڕۆژ 1kg', 'شیرەمەنی', 2000, 1500, { stock: 14, expiry: '2026-12-09' }),
        await P('پەنیری کیری', 'شیرەمەنی', 3500, 2700, { stock: 9 }),
        await P('چای ئەحمەد 500g', 'چا و قاوە', 6000, 4800, { stock: 12 }),
        await P('نیسکافێ گۆڵد', 'چا و قاوە', 9000, 7200, { stock: 0 }),
        await P('برنجی تایلەندی 5kg', 'برنج و دانەوێڵە', 12000, 10000, { stock: 10 }),
        await P('فاسۆلیای قوتو', 'کۆنسێرڤ', 1250, 900, { stock: 30 }),
        await P('فەیری 750ml', 'پاککەرەوە', 2750, 2100, { stock: 16 }),
        await P('شامپۆی هێد ئاند شۆڵدەرز', 'شامپۆ و جوانکاری', 5500, 4300, { stock: 8 }),
        await P('نانی سەمون', 'هی تر', 250, 180, { code: null, quick: true, stock: null }),
        await P('هێلکە (دانە)', 'هی تر', 250, 190, { code: null, quick: true, stock: null, icon: 'egg' }),
        await P('تەماتە', 'هی تر', 1000, 700, { code: null, quick: true, stock: null, kg: true, icon: 'apple' }),
        await P('کیسەی نایلۆن', 'پلاستیک و پەرداخ', 250, 60, { code: null, quick: true, stock: null }),
        await P('پەرداخی کاغەز', 'پلاستیک و پەرداخ', 500, 300, { code: null, quick: true, stock: null }),
        await P('سەهۆڵ', 'خواردنەوە', 500, 200, { code: null, quick: true, stock: null, icon: 'snowflake' }),
      ];
      const customers = [];
      for (const [name, phone, limit] of [
        ['هاوڕێ ئەحمەد', '07501234567', 150000],
        ['شیلان عومەر', '07701122334', 100000],
        ['کاوە مەحمود', '07504455667', 250000],
        ['نەسرین عەلی', '07709988776', 75000],
      ])
        customers.push(await createCustomer({ name, phone, note: '', limit }, actor));
      const { PRESETS } = await import(base + 'src/core/permissions.ts');
      await createUser({ name: 'ئاری', role: 'cashier', permissions: PRESETS[0].perms, maxDiscountPercent: 0, color: '#E46F00' }, '7391', actor);

      // Two days of trade.
      const day = (offset, h, m) => new Date(now.y, now.mo, now.d + offset, h, m).getTime();
      let rnd = 7;
      const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
      const pick = (arr) => arr[Math.floor(rand() * arr.length)];
      const lineOf = (p, qty) => ({
        key: Math.random().toString(36).slice(2),
        productId: p.id,
        name: p.name,
        barcode: null,
        unit: p.unit,
        packSize: 1,
        qtyMilli: qty * 1000,
        unitPrice: p.price,
        total: p.price * qty,
        unitCost: p.cost,
        originalPrice: null,
        note: null,
      });
      async function trade(offset, fromH, toH, count, shift) {
        for (let i = 0; i < count; i++) {
          const t = day(offset, fromH, 0) + Math.floor(((toH - fromH) * 3600_000 * (i + rand())) / count);
          const n = 1 + Math.floor(rand() * 4);
          const lines = [];
          for (let j = 0; j < n; j++) {
            const p = pick(products.filter((x) => x.unit === 'pc'));
            if (!lines.some((l) => l.productId === p.id)) lines.push(lineOf(p, 1 + Math.floor(rand() * 3)));
          }
          const total = lines.reduce((a, l) => a + l.total, 0);
          const credit = rand() < 0.12 ? pick(customers) : null;
          await completeSale({
            lines,
            discount: 0,
            cashReceived: credit ? 0 : Math.ceil(total / 5000) * 5000,
            creditPart: credit ? total : 0,
            customerId: credit ? credit.id : null,
            overLimitApproved: true,
            approvals: [],
            actor,
            shiftId: shift.id,
            schedule: settings.schedule,
            allowNegativeStock: true,
            now: t,
          });
        }
      }
      const y = await openShift(50000, actor, settings.schedule, day(-1, 8, 0));
      await trade(-1, 8, 22, 64, y);
      const { computeShiftTotals, expectedCashOf } = await import(base + 'src/db/shifts.ts');
      const expected = expectedCashOf ? expectedCashOf(y.openingCash, await computeShiftTotals(y.id)) : 0;
      await closeShift(y.id, expected - 1000, null, 'کەمی پارەی ورد', actor, day(-1, 23, 0));
      const t = await openShift(50000, actor, settings.schedule, day(0, 8, 0));
      await trade(0, 8, 11, 23, t);
    },
    { base: BASE, now: { y: NOW.getFullYear(), mo: NOW.getMonth(), d: NOW.getDate() } },
  );
  await page.reload();
  await login();
  mkdirSync(WORK, { recursive: true });
  (await import('node:fs')).writeFileSync(join(WORK, 'seeded'), '1');
}

await page.reload();
await wait(700);
await page.evaluate(
  async ({ base, theme }) => {
    const { db } = await import(base + 'src/db/db.ts');
    const row = await db.meta.get('settings');
    if (row.value.theme !== theme) await db.meta.put({ ...row, value: { ...row.value, theme } });
  },
  { base: BASE, theme: THEME },
);
await page.reload();
await wait(700);
const want = (n) => only.length === 0 || only.includes(n);

if (want('login')) {
  await shot('login');
}
await login();

if (want('sale')) {
  await go('#/sale');
  await shot('sale-empty');
  await scan('6261001002002');
  await scan('6261001001005');
  await scan('6261001001005');
  await scan('6261001003009');
  await page.locator('.quick-btn', { hasText: 'نانی سەمون' }).click();
  await wait(1300);
  await shot('sale-cart');
  await page.keyboard.press('F12');
  await wait(500);
  await shot('pay-cash');
  await keys('20000', 60);
  await wait(200);
  await shot('pay-cash-typed');
  await page.locator('.segmented button').nth(1).click();
  await wait(400);
  await shot('pay-credit-pick');
  await page.locator('.dialog .list-item').first().click();
  await wait(300);
  await shot('pay-credit');
  await page.locator('.segmented button').nth(0).click();
  await wait(300);
  await page.locator('.cash-btns button').first().click();
  await wait(900);
  await shot('done');
  await page.keyboard.press('Escape');
}
if (want('dashboard')) {
  await go('#/dashboard');
  await wait(600);
  await shot('dashboard');
}
if (want('products')) {
  await go('#/products');
  await shot('products');
}
if (want('customers')) {
  await go('#/customers');
  await page.locator('.customer-row, .list-item').first().click().catch(() => {});
  await wait(500);
  await shot('customers');
}
if (want('history')) {
  await go('#/history');
  await shot('history');
}
if (want('shift')) {
  await go('#/shift');
  await shot('shift');
}
if (want('reports')) {
  await go('#/reports');
  await wait(600);
  await shot('reports');
}
if (want('settings')) {
  await go('#/settings');
  await shot('settings');
}
if (want('guide')) {
  await go('#/guide');
  await shot('guide');
}

if (want('dialogs')) {
  await go('#/sale');
  await scan('6261001004006');
  await wait(400);
  await shot('dlg-unknown');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F3');
  await scan('6261001002002');
  await wait(400);
  await shot('dlg-price');
  await page.keyboard.press('Escape');
  await scan('6261001002002');
  await page.keyboard.press('F4');
  await wait(300);
  await page.keyboard.press('F5');
  await wait(400);
  await shot('dlg-held');
  await page.keyboard.press('Escape');
  await go('#/products');
  await page.getByRole('button', { name: /کاڵای نوێ/ }).click();
  await wait(500);
  await shot('dlg-product');
  await page.keyboard.press('Escape');
  await go('#/shift');
  await page.getByRole('button', { name: /داخستنی شەفت/ }).first().click();
  await wait(500);
  await shot('dlg-close-shift');
  await page.keyboard.press('Escape');
}

if (errors.length) console.log('page errors:\n' + errors.join('\n'));
await ctx.close();
console.log('done', W, H, THEME);
