// Builds the cashier training video (public/guide/training.mp4) from the real
// app: a demo market is set up in a throw-away Chrome profile, each step is
// captured as a still with a Kurdish caption, then ffmpeg turns the stills
// into short scenes with a soft crossfade and joins them.
//
// Usage: npm run build && npx vite preview --port 4173 &  node scripts/make-training.mjs
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const BASE = process.env.BASE ?? 'http://localhost:4173/mrmarket-pos/';
const WORK = process.env.WORK ?? '/tmp/mrm-training';
const OUT = resolve(process.env.OUT ?? 'public/guide/training.mp4');
const W = 1366;
const H = 768;
const FPS = 30;
const FADE = 0.45;

rmSync(WORK, { recursive: true, force: true });
mkdirSync(join(WORK, 'shots'), { recursive: true });
mkdirSync(join(WORK, 'scenes'), { recursive: true });

const ctx = await chromium.launchPersistentContext(join(WORK, 'profile'), {
  executablePath: '/usr/bin/google-chrome',
  viewport: { width: W, height: H },
  locale: 'en-US',
  timezoneId: 'Asia/Baghdad',
});
let minute = 0;
const setTime = async () => ctx.clock.setFixedTime(new Date(2026, 11, 7, 9, 30 + minute++));
await setTime();
const page = ctx.pages()[0] ?? (await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const wait = (ms) => page.waitForTimeout(ms);
async function keys(text, gap = 110) {
  for (const ch of text) {
    await page.keyboard.press(ch);
    await wait(gap);
  }
}
async function scan(code) {
  for (const ch of code) await page.keyboard.press(/\d/.test(ch) ? `Digit${ch}` : ch);
  await page.keyboard.press('Enter');
  await wait(450);
}
async function go(hash) {
  await page.evaluate((h) => (location.hash = h), hash);
  await wait(700);
}

// ---------------------------------------------------------------- 1. demo market
await page.goto(BASE);
await wait(800);
await page.getByText('دامەزراندنی سیستەمی نوێ').click();
await page.locator('input').nth(3).fill('بەڕێوەبەر');
await page.getByRole('button', { name: 'دواتر' }).click();
await wait(300);
await keys('4826');
await page.keyboard.press('Enter');
await wait(400);
await keys('4826');
await page.keyboard.press('Enter');
await wait(400);
await page.getByRole('button', { name: 'دواتر' }).click();
await page.getByRole('button', { name: /ئێستا نا/ }).click();
await wait(1200);
await page.locator('input[type=checkbox]').check();
await page.getByRole('button', { name: 'دەستپێکردنی سیستەمەکە' }).click();
await wait(800);
await keys('4826');
await page.keyboard.press('Enter');
await wait(1200);

async function product({ name, price, cost, code, category, stock }) {
  await go('#/products');
  await page.getByRole('button', { name: /کاڵای نوێ/ }).click();
  await wait(400);
  await page.locator('.dialog input[data-autofocus]').fill(name);
  if (category) await page.locator('.dialog select').first().selectOption({ label: category });
  await page.locator('.dialog input.num').nth(0).fill(String(price));
  if (cost) await page.locator('.dialog input.num').nth(1).fill(String(cost));
  if (stock) await page.locator('.dialog input.num').nth(2).fill(String(stock));
  if (code) {
    await page.locator('.dialog input[data-autofocus]').click();
    await scan(code);
  } else {
    await page.getByRole('button', { name: /بارکۆدی ناوخۆیی/ }).click();
    await wait(300);
  }
  await page.locator('.dialog-foot .btn.primary').click();
  await wait(600);
}
await product({ name: 'پیپسی 330ml', price: 750, cost: 520, code: '6261001001005', category: 'خواردنەوە', stock: 48 });
await product({ name: 'چیپسی لەیز گەورە', price: 1500, cost: 1100, code: '6261001002002', category: 'چیپس و سووکەخۆراک', stock: 30 });
await product({ name: 'شیری کاڵە 1L', price: 1500, cost: 1150, code: '6261001003009', category: 'شیرەمەنی', stock: 20 });
await product({ name: 'نانی سەمون', price: 250, cost: 180, quick: true, category: 'هی تر' });
await product({ name: 'کیسەی نایلۆن', price: 250, quick: true, category: 'پلاستیک و پەرداخ' });
await product({ name: 'پەرداخی کاغەز', price: 500, cost: 300, quick: true, category: 'پلاستیک و پەرداخ' });

// A customer who buys on credit.
await go('#/customers');
await page.getByRole('button', { name: 'کڕیاری نوێ' }).click();
await wait(400);
await page.locator('.dialog input[data-autofocus]').fill('هاوڕێ ئەحمەد');
await page.locator('.dialog input[inputmode=tel]').fill('07501234567');
await page.locator('.dialog input.num').last().fill('150000');
await page.getByRole('button', { name: 'پاشەکەوت' }).click();
await wait(600);

// A trusted cashier.
await go('#/settings/users');
await page.getByRole('button', { name: /بەکارهێنەری نوێ/ }).click();
await wait(400);
await page.locator('.dialog input[data-autofocus]').fill('ئاری');
await page.getByRole('button', { name: 'کاشێری متمانەپێکراو' }).click();
await page.locator('.dialog input[type=password]').nth(0).fill('7391');
await page.locator('.dialog input[type=password]').nth(1).fill('7391');
await page.locator('.dialog-foot .btn.primary').click();
await wait(700);
await page.getByRole('button', { name: 'قفڵکردن' }).click();
await wait(800);

// ---------------------------------------------------------------- 2. scenes
const scenes = [];
const BAND = 118; // caption band under the app, so nothing on screen is covered
async function shoot(step, text, seconds = 6.5) {
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await wait(250);
  const raw = await page.screenshot({ type: 'jpeg', quality: 92 });
  scenes.push({ raw: raw.toString('base64'), step, text, seconds });
}
async function card(title, sub, seconds) {
  const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>
    @font-face{font-family:V;src:url('${BASE}fonts/Vazirmatn-wght.woff2') format('woff2');font-weight:100 900}
    @font-face{font-family:K;src:url('${BASE}fonts/NotoKufiArabic-arabic-wght.woff2') format('woff2');font-weight:100 900;unicode-range:U+0600-06FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC}
    @font-face{font-family:F;src:url('${BASE}fonts/Baloo2-latin-wght.woff2') format('woff2');font-weight:400 800;unicode-range:U+0030-0039}
    body{margin:0;width:${W}px;height:${H + BAND}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;
    background:radial-gradient(90% 70% at 50% 34%,#1450da 0%,#00246c 55%,#001a52 100%);color:#fff;font-family:V,sans-serif;position:relative;overflow:hidden}
    body::after{content:'';position:absolute;inset:auto 0 0;height:10px;background:#FD7E03}
    img{width:300px;filter:drop-shadow(0 22px 34px rgba(0,0,0,.45))}h1{margin:10px 0 0;font:800 48px K,V,sans-serif}
    p{margin:0;font-size:24px;opacity:.85}</style></head>
    <body><img src="${BASE}icons/logo-900.webp"><h1>${title}</h1><p>${sub}</p></body></html>`;
  const p = await ctx.newPage();
  await p.setViewportSize({ width: W, height: H + BAND });
  await p.goto(BASE + 'setup/index.html'); // same origin, so the web fonts load (fonts need CORS otherwise)
  await p.setContent(html, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  const file = join(WORK, 'shots', `${String(scenes.length).padStart(2, '0')}.jpg`);
  await p.screenshot({ path: file, type: 'jpeg', quality: 92 });
  await p.close();
  scenes.push({ file, seconds });
}

/** App screenshot on top, caption band below: one frame of the video. */
async function compose() {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: W, height: H + BAND });
  await p.goto(BASE + 'setup/index.html'); // same origin, so the web fonts load
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    if (!s.raw) continue;
    const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>
      @font-face{font-family:V;src:url('${BASE}fonts/Vazirmatn-wght.woff2') format('woff2');font-weight:100 900}
    @font-face{font-family:K;src:url('${BASE}fonts/NotoKufiArabic-arabic-wght.woff2') format('woff2');font-weight:100 900;unicode-range:U+0600-06FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC}
    @font-face{font-family:F;src:url('${BASE}fonts/Baloo2-latin-wght.woff2') format('woff2');font-weight:400 800;unicode-range:U+0030-0039}
      body{margin:0;width:${W}px;height:${H + BAND}px;background:#00246c;font-family:V,sans-serif;overflow:hidden}
      .shot{display:block;width:${W}px;height:${H}px}
      .band{height:${BAND}px;display:flex;align-items:center;gap:18px;padding:0 36px;color:#fff;font-size:25px;font-weight:700;line-height:1.55;
        background:linear-gradient(180deg,#00246c,#001854);border-top:4px solid #FD7E03}
      .n{flex:none;width:54px;height:54px;border-radius:16px;background:#FD7E03;display:flex;align-items:center;justify-content:center;font:800 28px F,V,sans-serif;box-shadow:inset 0 -4px 0 rgba(0,0,0,.2)}
      .logo{flex:none;width:86px;margin-inline-start:auto;opacity:.95}</style></head>
      <body><img class="shot" src="data:image/jpeg;base64,${s.raw}"><div class="band"><div class="n">${s.step}</div><div class="t"></div><img class="logo" src="${BASE}icons/logo-360.webp"></div></body></html>`;
    await p.setContent(html, { waitUntil: 'networkidle' });
    await p.evaluate((t) => (document.querySelector('.t').textContent = t), s.text);
    await p.evaluate(() => document.fonts.ready);
    const file = join(WORK, 'shots', `${String(i).padStart(2, '0')}.jpg`);
    await p.screenshot({ path: file, type: 'jpeg', quality: 92 });
    s.file = file;
    delete s.raw;
  }
  await p.close();
}

await card('فێربوونی فرۆشتن', 'ڕێنمایی کاشێری MR Market', 4.5);

// Login
await setTime();
await page.locator('.user-tile, .login-users button', { hasText: 'ئاری' }).first().click().catch(() => page.getByText('ئاری').first().click());
await wait(400);
await shoot('1', 'سەرەتا ناوی خۆت دابگرە، پاشان PINەکەت بنووسە (بە دوگمەکان یان کیبۆرد).');
await keys('739');
await shoot('1', 'هەر ژمارەیەک بنووسیت خاڵێک پڕ دەبێتەوە. لە کۆتاییدا «باشە» یان Enter.', 5);
await keys('1');
await page.keyboard.press('Enter');
await wait(1000);

// Shift
await setTime();
await page.locator('input').first().fill('50000');
await shoot('2', 'سەرەتای ڕۆژ: پارەی ناو چەکمەجە بژمێرە، بینووسە و «کردنەوەی شەفت» دابگرە.');
await page.getByRole('button', { name: 'کردنەوەی شەفت' }).click();
await wait(1200);
await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
await shoot('3', 'ئەمە شاشەی فرۆشتنە: لای ڕاست سەبەتە، لای چەپ کۆی گشتی و دوگمەی پارەدان و دوگمە خێراکان.', 7);

// Scanning
await setTime();
await scan('6261001001005');
await scan('6261001002002');
await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
await shoot('4', 'کاڵاکە بە سکانەر سکان بکە. دەنگێک دەبیسیت و دەچێتە سەبەتەکە.');
await scan('6261001001005');
await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
await shoot('4', 'هەمان کاڵا دووبارە سکان بکەیت ژمارەکەی دەبێت بە 2. بە دوگمەکانی + و − یش دەگۆڕدرێت.');
await page.locator('.quick-grid button, .quick-btn', { hasText: 'کیسەی نایلۆن' }).first().click();
await wait(400);
await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
await shoot('5', 'کاڵای بێ بارکۆد (کیسە، نان، پەرداخ): لە دوگمە خێراکانی لای چەپ دای بگرە.');

// Pay
await page.keyboard.press('F12');
await wait(500);
await shoot('6', 'پارەدان (F12): دوگمەی ئەو پارەیەی کڕیار دەیدات دابگرە، وەک 10,000. فرۆشتنەکە یەکسەر تەواو دەبێت.', 7.5);
await page.getByRole('button', { name: '10,000', exact: true }).click();
await wait(900);
await shoot('7', 'باقی بۆ کڕیار بە گەورەیی پیشان دەدرێت. پارەکە بدەرەوە؛ شاشەکە خۆی دادەخرێت.');
await page.getByRole('button', { name: 'فرۆشتنی نوێ' }).click();
await wait(400);

// Unknown barcode
await setTime();
await scan('6261001004006');
await wait(300);
await shoot('8', 'بارکۆدێک کە هێشتا لە سیستەمدا نییە؟ «زیادکردنی ئەم کاڵایە» دابگرە.');
await page.getByRole('button', { name: /زیادکردنی ئەم کاڵایە/ }).click();
await wait(500);
await page.locator('.dialog input[data-autofocus]').fill('ئاوی کانزایی 1.5L');
await page.locator('.dialog select').first().selectOption({ label: 'خواردنەوە' });
await page.locator('.dialog input.num').nth(0).fill('500');
await shoot('8', 'ناو و نرخ بنووسە و «پاشەکەوت» بکە. لەمەودوا هەر سکانێک دەیناسێتەوە.', 7);
await page.locator('.dialog-foot .btn.primary').click();
await wait(700);
await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
await shoot('8', 'کاڵا نوێیەکە یەکسەر چووە ناو سەبەتەکە.', 5);

// Credit
await page.keyboard.press('F8');
await wait(600);
await page.locator('.dialog .list-item', { hasText: 'هاوڕێ ئەحمەد' }).first().click();
await wait(400);
await shoot('9', 'فرۆشتن بە قەرز (F8): کڕیارەکە هەڵبژێرە یان کارتەکەی سکان بکە. قەرزی ئێستا و سنوورەکەی دەبینیت.', 7.5);
await page.getByRole('button', { name: /تەواوکردنی فرۆشتن/ }).click();
await wait(700);
await page.getByRole('button', { name: 'فرۆشتنی نوێ' }).click();
await wait(400);

// Hold
await setTime();
await scan('6261001003009');
await page.keyboard.press('F4');
await wait(500);
await page.keyboard.press('F5');
await wait(500);
await shoot('10', 'کڕیارێک شتێکی لەبیر چوو؟ «هەڵگرتن» (F4) سەبەتەکە هەڵدەگرێت؛ لە «هەڵگیراوەکان» (F5) دەیکەیتەوە.', 7);
await page.keyboard.press('Escape');
await wait(300);

// Return
await go('#/history');
await page.locator('table.table tbody tr').last().click();
await wait(500);
await page.locator('.dialog-foot .btn.danger').click();
await wait(500);
await page.locator('.qty-stepper button', { hasText: '+' }).first().click();
await page.getByRole('button', { name: 'کڕیار پەشیمان بووەوە' }).click();
await wait(300);
await shoot('11', 'گەڕاندنەوە: بارکۆدی سەر وەسڵ سکان بکە، یان لە «فرۆشەکان» فرۆشتنەکە بکەرەوە. بڕ و هۆکار دیاری بکە.', 7.5);
await page.keyboard.press('Escape');
await wait(200);
await page.keyboard.press('Escape');
await wait(200);

// Close shift
await setTime();
await go('#/shift');
await page.getByRole('button', { name: /داخستنی شەفت/ }).first().click();
await wait(500);
const counts = [1, 0, 0, 0, 3, 1, 2];
for (let i = 0; i < counts.length; i++) if (counts[i]) await page.locator('.denom-input').nth(i).fill(String(counts[i]));
await wait(300);
await page.locator('.dialog-foot .btn.primary').click();
await wait(400);
await shoot('12', 'کۆتایی ڕۆژ: پارەکان بەپێی جۆر بژمێرە، «بینینی ئەنجام» دابگرە. ئەگەر جیاوازی هەبوو هۆکارەکەی بنووسە.', 8);

await card('سوپاس!', 'هەر پرسیارێکت هەبوو: بەشی «ڕێنمایی» لە سیستەمەکەدا', 4.5);
await compose();
await ctx.close();
if (errors.length) console.log('page errors:\n' + errors.join('\n'));

// ---------------------------------------------------------------- 3. video
writeFileSync(join(WORK, 'scenes.json'), JSON.stringify(scenes.map(({ file, seconds, step, text }) => ({ file, seconds, step, text }))));
if (process.env.SHOTS_ONLY) {
  console.log(`${scenes.length} stills in ${join(WORK, 'shots')}`);
  process.exit(0);
}
const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-an'];
const list = [];
scenes.forEach((s, i) => {
  const tmp = join(WORK, 'scenes', `s${String(i).padStart(2, '0')}.tmp.mp4`);
  const fin = tmp.replace('.tmp.mp4', '.mp4');
  if (i === 0) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', s.file, '-vf', `format=yuv420p,loop=-1:1,trim=duration=${s.seconds},fade=t=in:st=0:d=0.6`, ...enc, tmp]);
  } else {
    // The crossfade from the previous still lives inside this scene's file.
    const prev = scenes[i - 1].file;
    const filter = `[0]format=yuv420p,loop=-1:1,trim=duration=${FADE}[a];[1]format=yuv420p,loop=-1:1,trim=duration=${s.seconds + FADE}[b];[a][b]xfade=transition=fade:duration=${FADE}:offset=0${i === scenes.length - 1 ? `,fade=t=out:st=${s.seconds - 0.6}:d=0.6` : ''}[v]`;
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', prev, '-framerate', String(FPS), '-i', s.file, '-filter_complex', filter, '-map', '[v]', ...enc, tmp]);
  }
  renameSync(tmp, fin);
  list.push(`file '${fin}'`);
});
writeFileSync(join(WORK, 'list.txt'), list.join('\n') + '\n');
mkdirSync(resolve(OUT, '..'), { recursive: true });
const tmpOut = OUT.replace(/\.mp4$/, '.tmp.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(WORK, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', tmpOut]);
renameSync(tmpOut, OUT);
console.log(`${scenes.length} scenes -> ${OUT}`, existsSync(OUT));
