import JsBarcode from 'jsbarcode';
import qrcode from 'qrcode-generator';
import { formatDateTime } from '../core/dates';
import { formatNumber, formatQty } from '../core/money';
import type { Sale } from '../db/types';
import { settings } from '../app/state';
import fontUrl from '../assets/fonts/Vazirmatn-wght.woff2?url';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Barcode as inline SVG markup (EAN-13 when valid, otherwise Code 128). */
export function barcodeSvg(code: string, opts: { height?: number; width?: number; fontSize?: number } = {}): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const format = /^\d{13}$/.test(code) ? 'EAN13' : /^\d{8}$/.test(code) ? 'EAN8' : 'CODE128';
  try {
    JsBarcode(svg, code, { format, height: opts.height ?? 48, width: opts.width ?? 1.6, fontSize: opts.fontSize ?? 13, margin: 0, background: 'transparent' });
  } catch {
    JsBarcode(svg, code, { format: 'CODE128', height: opts.height ?? 48, width: opts.width ?? 1.4, fontSize: opts.fontSize ?? 13, margin: 0 });
  }
  return svg.outerHTML;
}

export function qrSvg(text: string, cell = 4): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: cell, margin: 0, scalable: true });
}

const BASE_CSS = (page: string) => `
@font-face{font-family:'Vazirmatn';src:url('${fontUrl}') format('woff2');font-weight:100 900;}
@page{${page}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;font-family:'Vazirmatn',sans-serif;color:#000;direction:rtl;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.num{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
`;

/**
 * Prints HTML through a hidden frame. With Chrome started with
 * --kiosk-printing (our desktop shortcut) it prints without a dialog.
 */
export async function printHtml(body: string, css: string, page = 'size: A4; margin: 10mm'): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html lang="ckb" dir="rtl"><head><meta charset="utf-8"><style>${BASE_CSS(page)}${css}</style></head><body>${body}</body></html>`);
  doc.close();
  await new Promise((r) => setTimeout(r, 50));
  try {
    await (frame.contentDocument as Document).fonts.ready;
  } catch {
    /* fonts API missing: print anyway */
  }
  await Promise.all(
    [...doc.images].map((img) => (img.complete ? Promise.resolve() : new Promise((r) => ((img.onload = r), (img.onerror = r))))),
  );
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  setTimeout(() => frame.remove(), 60_000);
}

export async function printReceipt(sale: Sale): Promise<void> {
  const s = settings.value;
  const width = s.printing.paperWidth;
  const logo = s.printing.showLogo ? `<img class="logo" src="${new URL('icons/logo-360.webp', document.baseURI).href}" alt="">` : '';
  const lines = sale.lines
    .map(
      (l) => `<tr><td colspan="3" class="n">${esc(l.name)}</td></tr>
      <tr class="d"><td class="num">${formatQty(l.qtyMilli)} × ${formatNumber(l.unitPrice)}</td><td></td><td class="num t">${formatNumber(l.total)}</td></tr>`,
    )
    .join('');
  const body = `
  <div class="r">
    ${logo}
    <div class="h">${esc(s.market.name)}</div>
    ${s.market.address ? `<div class="c">${esc(s.market.address)}</div>` : ''}
    ${s.market.phone ? `<div class="c num">${esc(s.market.phone)}</div>` : ''}
    <div class="sep"></div>
    <div class="row"><span>ژمارە</span><b class="num">${sale.number}</b></div>
    <div class="row"><span>کات</span><span class="num">${formatDateTime(sale.createdAt)}</span></div>
    <div class="row"><span>کاشێر</span><span>${esc(sale.userName)}</span></div>
    <div class="sep"></div>
    <table>${lines}</table>
    <div class="sep"></div>
    ${sale.discount > 0 ? `<div class="row"><span>داشکاندن</span><span class="num">${formatNumber(sale.discount)}</span></div>` : ''}
    <div class="row tot"><span>کۆی گشتی</span><span class="num">${formatNumber(sale.total)} د.ع</span></div>
    ${sale.creditPart > 0 ? `<div class="row"><span>قەرز (${esc(sale.customerName ?? '')})</span><span class="num">${formatNumber(sale.creditPart)}</span></div>` : ''}
    ${sale.cashPart > 0 ? `<div class="row"><span>وەرگیرا</span><span class="num">${formatNumber(sale.cashReceived)}</span></div><div class="row"><span>باقی</span><span class="num">${formatNumber(sale.change)}</span></div>` : ''}
    <div class="bc">${barcodeSvg(`S${sale.number}`, { height: 34, width: 1.4, fontSize: 11 })}</div>
    <div class="c foot">${esc(s.market.footer)}</div>
  </div>`;
  const css = `
  .r{width:${width - 6}mm;padding:2mm 0;font-size:${width === 58 ? 10.5 : 12}pt}
  .logo{display:block;width:${width === 58 ? 30 : 38}mm;margin:0 auto 1mm}
  .h{text-align:center;font-weight:800;font-size:1.35em}
  .c{text-align:center}
  .sep{border-top:1px dashed #000;margin:2mm 0}
  .row{display:flex;justify-content:space-between;gap:2mm}
  .tot{font-weight:900;font-size:1.3em}
  table{width:100%;border-collapse:collapse}
  td.n{font-weight:700;padding-top:1mm}
  tr.d td{font-size:.92em}
  td.t{text-align:left;font-weight:700}
  .bc{text-align:center;margin-top:2mm}
  .bc svg{max-width:100%;height:auto}
  .foot{margin-top:1mm;font-weight:700}`;
  await printHtml(body, css, `size: ${width}mm auto; margin: 0`);
}
