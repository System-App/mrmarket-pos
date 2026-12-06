// Renders the small "MR" mark icons and the iPhone splash screens with Chrome,
// so Kurdish text is shaped correctly. Run: node scripts/render-assets.mjs
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'public/icons');
const splashOut = resolve(root, 'public/m/splash');
mkdirSync(splashOut, { recursive: true });

const font = readFileSync(resolve(root, 'node_modules/vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2')).toString('base64');
const logo = readFileSync(resolve(root, 'public/icons/logo-900.webp')).toString('base64');
const fontFace = `@font-face{font-family:Vz;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;}`;

// Simplified mark: navy tile, orange arch, white M + orange R (as on the logo sign).
function markSvg(size) {
  const small = size <= 32;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A3FBF"/><stop offset="1" stop-color="#001C58"/></linearGradient>
    <clipPath id="c"><rect width="512" height="512" rx="${small ? 96 : 112}"/></clipPath>
  </defs>
  <g clip-path="url(#c)">
    <rect width="512" height="512" fill="url(#g)"/>
    ${small ? '' : '<circle cx="512" cy="0" r="112" fill="none" stroke="#FD7E03" stroke-width="40"/>'}
  </g>
  <g transform="translate(256 ${small ? 346 : 368}) skewX(-9)">
    <text x="0" y="0" text-anchor="middle" font-family="Vz" font-weight="900" font-size="${small ? 300 : 244}" letter-spacing="-8"><tspan fill="#FFFFFF">M</tspan><tspan fill="#FD7E03">R</tspan></text>
  </g>
</svg>`;
}

// iPhone portrait screens: CSS width, height, device pixel ratio.
const IPHONES = [
  [440, 956, 3],
  [430, 932, 3],
  [428, 926, 3],
  [420, 912, 3],
  [414, 896, 3],
  [414, 896, 2],
  [414, 736, 3],
  [402, 874, 3],
  [393, 852, 3],
  [390, 844, 3],
  [375, 812, 3],
  [375, 667, 2],
  [320, 568, 2],
];

function splashHtml() {
  return `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>${fontFace}
  html,body{margin:0;height:100%;}
  body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4vh;
    background:radial-gradient(120% 60% at 50% 0%,#E8EFFC 0%,#FFFFFF 60%);font-family:Vz;color:#00246C;}
  img{width:70vw;max-width:520px;filter:drop-shadow(0 18px 28px rgba(0,36,108,.18));}
  .t{font-weight:800;font-size:7vw;letter-spacing:-.01em;margin-top:1vh}
  .s{font-weight:500;font-size:4.4vw;color:#5B6785;margin-top:-2vh}
  .bar{position:fixed;bottom:7vh;width:18vw;height:1.1vw;border-radius:99px;background:#FD7E03;}
  </style></head><body><img src="data:image/webp;base64,${logo}"><div class="t">ڕاپۆرتی بەڕێوەبەر</div><div class="s">MR Market</div><div class="bar"></div></body></html>`;
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
try {
  // Mark icons at every small size, rendered directly at that size (crisper than downscaling).
  for (const size of [16, 24, 32, 48, 64, 96, 128]) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<html><head><style>${fontFace}html,body{margin:0;background:transparent}</style></head><body>${markSvg(size)}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(out, `mark-${size}.png`), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    await page.close();
  }
  writeFileSync(resolve(out, 'mark.svg'), markSvg(512).replace('font-family="Vz"', 'font-family="Vazirmatn, Arial, sans-serif"'));

  const links = [];
  for (const [w, h, dpr] of IPHONES) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    await page.setContent(splashHtml());
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(100);
    const name = `splash-${w * dpr}x${h * dpr}.jpg`;
    await page.screenshot({ path: resolve(splashOut, name), type: 'jpeg', quality: 86 });
    await page.close();
    links.push(
      `<link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)" href="./splash/${name}">`,
    );
  }
  writeFileSync(resolve(root, 'scripts/splash-links.html'), links.join('\n') + '\n');
} finally {
  await browser.close();
}
console.log('rendered mark icons and', IPHONES.length, 'splash screens');
