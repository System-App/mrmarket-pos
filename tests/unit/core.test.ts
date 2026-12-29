import { describe, expect, it } from 'vitest';
import { matchesQuery, normalizeForSearch, toLatinDigits } from '../../src/core/text';
import { formatIQD, formatQty, lineTotal, parseAmount, parseQtyToMilli, quickCashOptions, roundToStep } from '../../src/core/money';
import { barcodeVariants, checkBarcode, gs1CheckDigit, isInternalBarcode, makeInternalBarcode, parseCustomerCard, customerCardPayload } from '../../src/core/barcode';
import { businessDateOf, closingTimeOf, dayBoundaryMinutes, hoursFor, validateSchedule, type WorkSchedule } from '../../src/core/businessDay';
import { formatDate, formatTime12 } from '../../src/core/dates';
import { generateRecoveryKey, hashSecret, isValidPin, isWeakPin, normalizeRecoveryKey, verifySecret } from '../../src/core/crypto';
import { can } from '../../src/core/permissions';
import { buildXlsx } from '../../src/core/xlsx';
import { crc32 } from '../../src/core/zip';

describe('text', () => {
  it('converts Kurdish and Persian digits', () => {
    expect(toLatinDigits('٥٠٠٠')).toBe('5000');
    expect(toLatinDigits('۱۲۳')).toBe('123');
    expect(toLatinDigits('١٫٥')).toBe('1.5');
  });
  it('folds Arabic-keyboard spelling to Kurdish for search', () => {
    expect(normalizeForSearch('شامپوي')).toBe(normalizeForSearch('شامپۆی'));
    expect(normalizeForSearch('كێك')).toBe(normalizeForSearch('کێک'));
    expect(normalizeForSearch('پەرداخ')).toBe(normalizeForSearch('پهرداخ'));
    expect(matchesQuery(normalizeForSearch('چیپسی لەیز گەورە'), normalizeForSearch('لەیز چیپس'))).toBe(true);
    expect(matchesQuery(normalizeForSearch('ئاوی کانزایی'), normalizeForSearch('شیر'))).toBe(false);
  });
});

describe('money', () => {
  it('formats dinars with thousands separators', () => {
    expect(formatIQD(5000)).toBe('5,000 د.ع');
    expect(formatIQD(1250000)).toBe('1,250,000 د.ع');
    expect(formatIQD(-750)).toBe('-750 د.ع');
  });
  it('parses money typed in any digits and refuses decimals', () => {
    expect(parseAmount('25,000')).toBe(25000);
    expect(parseAmount('٢٥٠٠٠')).toBe(25000);
    expect(parseAmount('12.5')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
  it('handles quantities in thousandths without float drift', () => {
    expect(parseQtyToMilli('1.25')).toBe(1250);
    expect(parseQtyToMilli('٠٫٧٥')).toBe(750);
    expect(parseQtyToMilli('2')).toBe(2000);
    expect(parseQtyToMilli('1.2345')).toBeNull();
    expect(formatQty(1250)).toBe('1.25');
    expect(lineTotal(3000, 1250)).toBe(3750);
    expect(lineTotal(1000, 333)).toBe(333);
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += parseQtyToMilli('0.1')!;
    expect(sum).toBe(1000);
  });
  it('rounds to 250 and suggests cash', () => {
    expect(roundToStep(3600, 250)).toBe(3500);
    expect(roundToStep(3625, 250)).toBe(3750);
    expect(quickCashOptions(3750)).toEqual([3750, 4000, 5000, 10000, 25000]);
  });
});

describe('barcode', () => {
  it('validates EAN-13 check digits', () => {
    expect(checkBarcode('4006381333931')).toMatchObject({ ok: true, kind: 'EAN-13' });
    // A check digit that does not fit is noted, not refused: it is what is printed.
    expect(checkBarcode('4006381333931')).toMatchObject({ checksumOk: true });
    expect(checkBarcode('4006381333932')).toMatchObject({ ok: true, kind: 'EAN-13', checksumOk: false });
    expect(checkBarcode('٤٠٠٦٣٨١٣٣٣٩٣١')).toMatchObject({ ok: true, code: '4006381333931' });
    expect(checkBarcode('96385074')).toMatchObject({ ok: true, kind: 'EAN-8' });
    expect(checkBarcode('036000291452')).toMatchObject({ ok: true, kind: 'UPC-A' });
    expect(checkBarcode('ABC-123')).toMatchObject({ ok: true, kind: 'TEXT' });
    expect(checkBarcode('  ')).toMatchObject({ ok: false, reason: 'empty' });
  });
  it('lists the forms other scanners send for the same code', () => {
    expect(barcodeVariants('036000291452')).toEqual(['036000291452', '0036000291452']);
    expect(barcodeVariants('0036000291452')).toEqual(['0036000291452', '036000291452']);
    expect(barcodeVariants(']E04006381333931')).toEqual([']E04006381333931', ']E04006381333931'.toUpperCase(), '4006381333931'].filter((x, i, a) => a.indexOf(x) === i));
    expect(barcodeVariants('abc-1')).toEqual(['abc-1', 'ABC-1']);
    expect(barcodeVariants(' ٤٠٠٦ ')).toEqual(['4006']);
  });
  it('makes valid internal barcodes in the in-store range', () => {
    const code = makeInternalBarcode(1);
    expect(code).toHaveLength(13);
    expect(code.startsWith('20')).toBe(true);
    expect(isInternalBarcode(code)).toBe(true);
    expect(checkBarcode(code).ok).toBe(true);
    expect(gs1CheckDigit('400638133393')).toBe(1);
  });
  it('round-trips customer card codes', () => {
    expect(parseCustomerCard(customerCardPayload('AB12CD34'))).toBe('AB12CD34');
    expect(parseCustomerCard('4006381333931')).toBeNull();
  });
});

describe('business day', () => {
  const schedule: WorkSchedule = {
    seasons: [
      { id: 's', name: 'هاوین', start: '04-01', hours: { open: '08:00', close: '01:00' }, weekdays: { 5: { open: '14:00', close: '01:00' } } },
      { id: 'w', name: 'زستان', start: '11-01', hours: { open: '08:00', close: '23:00' } },
    ],
    specials: [{ id: 'r', name: 'ڕەمەزان', from: '2027-02-08', to: '2027-03-09', hours: { open: '16:00', close: '03:00' } }],
  };
  const at = (s: string) => new Date(s).getTime();

  it('picks season, weekday override and special period', () => {
    expect(hoursFor('2026-12-06', schedule).label).toBe('زستان');
    expect(hoursFor('2027-01-15', schedule).label).toBe('زستان'); // wraps from previous year
    expect(hoursFor('2026-07-09', schedule).open).toBe('08:00'); // Thursday
    expect(hoursFor('2026-07-10', schedule).open).toBe('14:00'); // Friday override
    expect(hoursFor('2027-02-20', schedule)).toMatchObject({ label: 'ڕەمەزان', close: '03:00' });
  });
  it('puts after-midnight sales on the previous business day', () => {
    // Summer: closes 01:00, opens 08:00 -> boundary 04:30
    expect(dayBoundaryMinutes('2026-07-08', schedule)).toBe(270);
    expect(businessDateOf(at('2026-07-08T00:30:00'), schedule)).toBe('2026-07-07');
    expect(businessDateOf(at('2026-07-08T04:29:00'), schedule)).toBe('2026-07-07');
    expect(businessDateOf(at('2026-07-08T04:31:00'), schedule)).toBe('2026-07-08');
    expect(businessDateOf(at('2026-07-08T09:00:00'), schedule)).toBe('2026-07-08');
  });
  it('handles winter closing before midnight', () => {
    // Winter: closes 23:00, opens 08:00 -> boundary 03:30
    expect(dayBoundaryMinutes('2026-12-06', schedule)).toBe(210);
    expect(businessDateOf(at('2026-12-06T23:30:00'), schedule)).toBe('2026-12-06');
    expect(businessDateOf(at('2026-12-07T02:00:00'), schedule)).toBe('2026-12-06');
  });
  it('handles Ramadan closing at 03:00 and opening 16:00', () => {
    expect(businessDateOf(at('2027-02-21T02:30:00'), schedule)).toBe('2027-02-20');
    expect(businessDateOf(at('2027-02-21T10:00:00'), schedule)).toBe('2027-02-21');
  });
  it('computes closing time after midnight', () => {
    expect(closingTimeOf('2026-07-08', schedule)).toBe(at('2026-07-09T01:00:00'));
    expect(closingTimeOf('2026-12-06', schedule)).toBe(at('2026-12-06T23:00:00'));
  });
  it('validates schedules', () => {
    expect(validateSchedule(schedule)).toEqual([]);
    expect(validateSchedule({ seasons: [], specials: [] }).length).toBeGreaterThan(0);
  });
});

describe('dates', () => {
  it('formats dates and 12-hour times', () => {
    expect(formatDate('2026-12-06')).toBe('06/12/2026');
    expect(formatTime12(new Date('2026-12-06T20:30:00').getTime())).toBe('8:30 PM');
    expect(formatTime12(new Date('2026-12-06T00:05:00').getTime())).toBe('12:05 AM');
    expect(formatTime12(new Date('2026-12-06T12:00:00').getTime())).toBe('12:00 PM');
  });
});

describe('crypto', () => {
  it('hashes and verifies PINs', async () => {
    const h = await hashSecret('4826');
    expect(await verifySecret('4826', h)).toBe(true);
    expect(await verifySecret('4827', h)).toBe(false);
    expect(h.hash).not.toContain('4826');
  });
  it('rejects invalid and weak PINs', () => {
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('1234567')).toBe(false);
    expect(isValidPin('4826')).toBe(true);
    expect(isWeakPin('1111')).toBe(true);
    expect(isWeakPin('1234')).toBe(true);
    expect(isWeakPin('4321')).toBe(true);
    expect(isWeakPin('4826')).toBe(false);
  });
  it('generates readable recovery keys', () => {
    const k = generateRecoveryKey();
    expect(k).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(normalizeRecoveryKey(k.toLowerCase())).toBe(k.replace(/-/g, ''));
  });
});

describe('permissions', () => {
  it('gives managers everything and cashiers only what was granted', () => {
    expect(can({ role: 'manager', permissions: {} }, 'refund')).toBe(true);
    expect(can({ role: 'cashier', permissions: { refund: true } }, 'refund')).toBe(true);
    expect(can({ role: 'cashier', permissions: {} }, 'refund')).toBe(false);
    expect(can(null, 'refund')).toBe(false);
  });
});

describe('xlsx', () => {
  it('writes a zip with correct CRC and structure', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const bytes = buildXlsx([{ name: 'فرۆش', columns: [{ header: 'ناو' }, { header: 'نرخ', money: true }], rows: [['چا', 5000]] }]);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('rightToLeft="1"');
    expect(text).toContain('<v>5000</v>');
  });
});

import { imagesToPdf, pageCuts } from '../../src/core/pdf';

describe('pdf', () => {
  it('writes a valid PDF structure with a correct xref table', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = imagesToPdf([
      { jpeg, width: 100, height: 140 },
      { jpeg, width: 100, height: 60 },
    ]);
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 2');
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    // Every xref offset points at "<id> 0 obj".
    const entries = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(entries.length).toBe(8);
    entries.forEach((off, i) => expect(text.slice(off, off + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  });

  it('cuts pages on row boundaries', () => {
    expect(pageCuts(500, 1000, [])).toEqual([]);
    expect(pageCuts(2500, 1000, [300, 600, 900, 1100, 1700, 1950, 2300])).toEqual([900, 1700]);
    expect(pageCuts(3000, 1000, [300, 600, 900, 1100, 1700, 1950, 2300])).toEqual([900, 1700, 2300]);
    // No row in range: hard cut at the page height.
    expect(pageCuts(2100, 1000, [])).toEqual([1000, 2000]);
  });
});

import { makeConnectionCode, parseConnectionCode } from '../../src/core/phoneCode';

describe('phone connection code', () => {
  it('round-trips and rejects junk', () => {
    const info = { apiKey: 'AIzaSyD-x_y', authDomain: 'mrm.firebaseapp.com', projectId: 'mrm', appId: '1:2:web:3', storeId: 'main' };
    const code = makeConnectionCode(info);
    expect(code.startsWith('MRMC1:')).toBe(true);
    expect(code).not.toMatch(/[+/=]/);
    expect(parseConnectionCode(`  ${code}\n`)).toEqual(info);
    expect(parseConnectionCode('MRMC1:@@@')).toBeNull();
    expect(parseConnectionCode('hello')).toBeNull();
  });
});
