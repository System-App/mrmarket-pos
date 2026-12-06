import { toLatinDigits } from './text';

// Money is always a whole number of Iraqi dinars. Quantities are stored in
// thousandths ("milli") so 1 piece = 1000 and 1.250 kg = 1250 grams.

export const MILLI = 1000;

const intFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const qtyFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });

/** 5000 -> "5,000" */
export function formatNumber(value: number): string {
  return intFormat.format(Math.round(value));
}

/** 5000 -> "5,000 د.ع" */
export function formatIQD(value: number): string {
  return `${formatNumber(value)} د.ع`;
}

/** Parses typed money in any digit system; returns null for invalid input. */
export function parseAmount(input: string): number | null {
  const s = toLatinDigits(input).replace(/[,\s]/g, '').trim();
  if (s === '') return null;
  if (!/^-?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

/** Parses a quantity such as "2", "1.25" or "١٫٥" into milli units. */
export function parseQtyToMilli(input: string): number | null {
  const s = toLatinDigits(input).replace(/[\s,]/g, '').trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const milli = Number(whole) * MILLI + Number((frac + '000').slice(0, 3));
  return Number.isSafeInteger(milli) ? milli : null;
}

export function toMilli(qty: number): number {
  return Math.round(qty * MILLI);
}

export function fromMilli(milli: number): number {
  return milli / MILLI;
}

/** 1250 -> "1.25", 3000 -> "3" */
export function formatQty(milli: number): string {
  return qtyFormat.format(milli / MILLI);
}

/** Total for a line: unit price (per piece or per kg) times quantity. */
export function lineTotal(unitPrice: number, qtyMilli: number): number {
  // Integer arithmetic first, then one rounding step.
  return Math.round((unitPrice * qtyMilli) / MILLI);
}

/** Rounds to the nearest step (e.g. 250 dinars). Halves round up. */
export function roundToStep(value: number, step: number): number {
  if (step <= 1) return Math.round(value);
  return Math.round(value / step) * step;
}

/** Percent of a total, rounded to whole dinars. */
export function percentOf(total: number, percent: number): number {
  return Math.round((total * percent) / 100);
}

/** Iraqi dinar notes used in quick-cash buttons and cash counting. */
export const IQD_DENOMINATIONS = [50000, 25000, 10000, 5000, 1000, 500, 250] as const;

/** Suggests cash amounts a customer is likely to hand over for a total. */
export function quickCashOptions(total: number): number[] {
  if (total <= 0) return [];
  const options = new Set<number>([total]);
  for (const note of [1000, 5000, 10000, 25000, 50000]) {
    const rounded = Math.ceil(total / note) * note;
    if (rounded >= total) options.add(rounded);
  }
  return [...options].sort((a, b) => a - b).slice(0, 5);
}
