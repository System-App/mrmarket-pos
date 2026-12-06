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

/** Renders a DOM element to a PNG (for sending statements or lists on WhatsApp). */
export async function elementToPng(el: HTMLElement, filename: string): Promise<void> {
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(el, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true });
  if (!blob) throw new Error('وێنەکە دروست نەکرا');
  downloadBytes(blob, filename, 'image/png');
}
