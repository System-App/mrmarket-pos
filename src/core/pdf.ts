// Minimal PDF writer: one JPEG image per A4 page. Used to export statements
// and reports as PDF without any library or print dialog.

export interface PdfImagePage {
  jpeg: Uint8Array;
  /** Pixel size of the JPEG. */
  width: number;
  height: number;
}

const A4_W = 595.28;
const A4_H = 841.89;

export function imagesToPdf(pages: PdfImagePage[], margin = 28): Uint8Array {
  if (pages.length === 0) throw new Error('no pages');
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    size += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = size;
    push(`${id} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  // Object ids: 1 catalog, 2 page tree, then 3 per page (page, content, image).
  const pageIds = pages.map((_, i) => 3 + i * 3);
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  object(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () => push(`<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`));

  pages.forEach((p, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const maxW = A4_W - margin * 2;
    const maxH = A4_H - margin * 2;
    const scale = Math.min(maxW / p.width, maxH / p.height);
    const w = p.width * scale;
    const h = p.height * scale;
    const x = (A4_W - w) / 2;
    const y = A4_H - margin - h; // top aligned
    const content = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im0 Do Q`;
    object(pageId, () =>
      push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`),
    );
    object(contentId, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    object(imageId, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream');
    });
  });

  const total = 3 + pages.length * 3;
  const xrefAt = size;
  let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let id = 1; id < total; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * Picks where to cut a tall image into pages: as close as possible to the page
 * height, but on a row boundary so no line of text is cut in half.
 */
export function pageCuts(totalHeight: number, pageHeight: number, rowBottoms: number[]): number[] {
  const cuts: number[] = [];
  const rows = [...rowBottoms].sort((a, b) => a - b);
  let start = 0;
  while (totalHeight - start > pageHeight) {
    const limit = start + pageHeight;
    let best = -1;
    for (const r of rows) {
      if (r > start + pageHeight * 0.5 && r <= limit) best = r;
    }
    const cut = best > 0 ? best : limit;
    cuts.push(cut);
    start = cut;
  }
  return cuts;
}
