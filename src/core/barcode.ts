import { toLatinDigits } from './text';

/** Strips spaces, control characters and converts digits to Latin. */
export function cleanBarcode(raw: string): string {
  return toLatinDigits(raw).replace(/[\s\u0000-\u001F\u007F​-‏﻿]/g, '').trim();
}

/** GS1 mod-10 check digit for the digits before the check digit. */
export function gs1CheckDigit(body: string): number {
  let sum = 0;
  // Weights alternate 3,1,3,1... starting from the rightmost body digit.
  for (let i = body.length - 1, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) {
    sum += Number(body[i]) * w;
  }
  return (10 - (sum % 10)) % 10;
}

export function hasValidGs1CheckDigit(code: string): boolean {
  if (!/^\d+$/.test(code) || code.length < 2) return false;
  return gs1CheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

export type BarcodeCheck =
  | {
      ok: true;
      code: string;
      kind: string;
      /** False when a retail-length number has a check digit that does not fit. */
      checksumOk: boolean;
    }
  | { ok: false; reason: 'empty' | 'chars' };

/**
 * Cleans a scanned or typed code and says what it is. Every printable code is
 * accepted, also a retail number whose check digit does not fit: scanners
 * check the digit themselves before sending, so such a code is what is printed
 * on the product (some local and imported goods carry them), and refusing it
 * meant the product could never be sold by scanning.
 */
export function checkBarcode(raw: string): BarcodeCheck {
  const code = cleanBarcode(raw);
  if (!code) return { ok: false, reason: 'empty' };
  if (/^\d+$/.test(code) && [8, 12, 13, 14].includes(code.length)) {
    const kind = { 8: 'EAN-8', 12: 'UPC-A', 13: 'EAN-13', 14: 'GTIN-14' }[code.length]!;
    return { ok: true, code, kind, checksumOk: hasValidGs1CheckDigit(code) };
  }
  if (!/^[\x20-\x7E]+$/.test(code)) return { ok: false, reason: 'chars' };
  return { ok: true, code, kind: /^\d+$/.test(code) ? 'NUMERIC' : 'TEXT', checksumOk: true };
}

/**
 * The same code in the forms different scanners send it, to find a product
 * whichever was used to register it: as cleaned and in upper case, without a
 * symbology prefix ("]E0", "]C1"), and a UPC-A with or without the leading 0
 * that makes it an EAN-13 (GTIN-14 likewise).
 */
export function barcodeVariants(raw: string): string[] {
  const out: string[] = [];
  const add = (x: string) => {
    if (x && !out.includes(x)) out.push(x);
  };
  let c = cleanBarcode(raw);
  add(c);
  add(c.toUpperCase());
  if (/^\][A-Za-z][0-9A-Za-z]./.test(c)) {
    c = c.slice(3);
    add(c);
    add(c.toUpperCase());
  }
  if (/^\d+$/.test(c)) {
    if (c.length === 12) add('0' + c);
    if (c.length === 13 && c[0] === '0') add(c.slice(1));
    if (c.length === 14 && c[0] === '0') {
      add(c.slice(1));
      if (c[1] === '0') add(c.slice(2));
    }
  }
  return out;
}

/**
 * Internal EAN-13 for items without a barcode. Prefix 20 belongs to the GS1
 * range reserved for use inside a store, so it never collides with a real
 * product's barcode.
 */
export function makeInternalBarcode(sequence: number): string {
  if (!Number.isSafeInteger(sequence) || sequence < 1 || sequence > 9_999_999_999) {
    throw new RangeError('internal barcode sequence out of range');
  }
  const body = '20' + String(sequence).padStart(10, '0');
  return body + String(gs1CheckDigit(body));
}

export function isInternalBarcode(code: string): boolean {
  return /^20\d{11}$/.test(code) && hasValidGs1CheckDigit(code);
}

/** Customer cards use a QR payload that cannot be mistaken for a product. */
export function customerCardPayload(cardCode: string): string {
  return `MRC:${cardCode}`;
}

export function parseCustomerCard(scanned: string): string | null {
  const m = /^MRC:([A-Z0-9]{6,16})$/.exec(cleanBarcode(scanned).toUpperCase());
  return m ? m[1] : null;
}
