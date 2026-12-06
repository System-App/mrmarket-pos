export function downloadBytes(bytes: Uint8Array | Blob, filename: string, type = 'application/octet-stream'): void {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes as BlobPart], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 15_000);
}

/** The colour behind an element, so exports keep the look of the current theme. */
function backgroundOf(el: HTMLElement): string {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const c = getComputedStyle(n).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
  }
  return getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff';
}

/** Renders a DOM element to a PNG (for sending statements or lists on WhatsApp). */
export async function elementToPng(el: HTMLElement, filename: string): Promise<void> {
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(el, { pixelRatio: 2, backgroundColor: backgroundOf(el), cacheBust: true });
  if (!blob) throw new Error('وێنەکە دروست نەکرا');
  downloadBytes(blob, filename, 'image/png');
}

/** Renders a DOM element to an A4 PDF, cutting pages between table rows. */
export async function elementToPdf(el: HTMLElement, filename: string): Promise<void> {
  const { toCanvas } = await import('html-to-image');
  const { imagesToPdf, pageCuts } = await import('../core/pdf');
  const ratio = 2;
  const bg = backgroundOf(el);
  const canvas = await toCanvas(el, { pixelRatio: ratio, backgroundColor: bg, cacheBust: true });
  const top = el.getBoundingClientRect().top;
  const rows = [...el.querySelectorAll('tr, [data-row]')].map((r) => Math.round((r.getBoundingClientRect().bottom - top) * ratio));
  // A4 content box is about 539 x 786 pt: keep the same proportion in pixels.
  const pageHeight = Math.floor(canvas.width * (786 / 539));
  const cuts = [0, ...pageCuts(canvas.height, pageHeight, rows), canvas.height];
  const pages = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const h = cuts[i + 1] - cuts[i];
    if (h <= 0) continue;
    const part = document.createElement('canvas');
    part.width = canvas.width;
    part.height = h;
    const ctx = part.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, part.width, h);
    ctx.drawImage(canvas, 0, cuts[i], canvas.width, h, 0, 0, canvas.width, h);
    const blob = await new Promise<Blob | null>((r) => part.toBlob(r, 'image/jpeg', 0.92));
    if (!blob) throw new Error('PDF دروست نەکرا');
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: part.width, height: h });
  }
  downloadBytes(imagesToPdf(pages), filename, 'application/pdf');
}
