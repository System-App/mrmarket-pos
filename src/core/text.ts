// Text helpers for Kurdish (Sorani) input typed on Kurdish, Arabic or
// English keyboards.

const DIGIT_MAP: Record<string, string> = {};
// Arabic-Indic digits ٠-٩ and Extended Arabic-Indic (Persian) ۰-۹.
for (let i = 0; i < 10; i++) {
  DIGIT_MAP[String.fromCharCode(0x0660 + i)] = String(i);
  DIGIT_MAP[String.fromCharCode(0x06f0 + i)] = String(i);
}
DIGIT_MAP['٫'] = '.'; // Arabic decimal separator
DIGIT_MAP['٬'] = ','; // Arabic thousands separator

/** Converts Kurdish/Arabic/Persian digits to Latin digits. */
export function toLatinDigits(input: string): string {
  let out = '';
  for (const ch of input) out += DIGIT_MAP[ch] ?? ch;
  return out;
}

const INVISIBLE = /[​-‏‪-‮⁦-⁩﻿ـ]/g; // zero-width, bidi marks, tatweel
const DIACRITICS = /[ً-ٰٟۖ-ۭ]/g;

const FOLD: Record<string, string> = {
  'ي': 'ی', // ي -> ی
  'ى': 'ی', // ى -> ی
  'ێ': 'ی', // ێ -> ی (search only)
  'ك': 'ک', // ك -> ک
  'ة': 'ە', // ة -> ە
  'ه': 'ە', // ه -> ە
  'ھ': 'ە', // ھ -> ە
  'أ': 'ا', // أ -> ا
  'إ': 'ا', // إ -> ا
  'آ': 'ا', // آ -> ا
  'ٱ': 'ا', // ٱ -> ا
  'ؤ': 'و', // ؤ -> و
  'ۆ': 'و', // ۆ -> و (search only)
  'ڕ': 'ر', // ڕ -> ر (search only)
  'ڵ': 'ل', // ڵ -> ل (search only)
  'ئ': '', // ئ (hamza seat) is often omitted when typing
};

/**
 * Folds a string for forgiving search. Never store the result as a display
 * value: it deliberately merges letters that are distinct in Kurdish.
 */
export function normalizeForSearch(input: string): string {
  let s = toLatinDigits(input).replace(INVISIBLE, '').replace(DIACRITICS, '').toLowerCase();
  let out = '';
  for (const ch of s) out += FOLD[ch] ?? ch;
  return out.replace(/\s+/g, ' ').trim();
}

// Only different code points for the same letter (Arabic and Kurdish forms).
const LIGHT: Record<string, string> = {
  'ي': 'ی',
  'ى': 'ی',
  'ك': 'ک',
  'ھ': 'ه',
  'ة': 'ە',
  'أ': 'ا',
  'إ': 'ا',
  'آ': 'ا',
  'ٱ': 'ا',
};

/**
 * A light fold that keeps every Kurdish letter apart (ڕ and ر, ێ and ی, ئ),
 * for the letter keys of the quick product finder: the keys show real
 * letters, the way the names are written.
 */
export function lightNormalize(input: string): string {
  const s = toLatinDigits(input).replace(INVISIBLE, '').replace(DIACRITICS, '').toLowerCase();
  let out = '';
  for (const ch of s) out += LIGHT[ch] ?? ch;
  return out.replace(/\s+/g, ' ').trim();
}

/** Sorani alphabet order, for showing letters the way people look for them. */
export const KURDISH_ALPHABET = 'ئابپتجچحخدرڕزژسشعغفڤقکگلڵمنوۆهەیێ';

export function letterOrder(ch: string): number {
  const i = KURDISH_ALPHABET.indexOf(ch);
  if (i >= 0) return i;
  const code = ch.codePointAt(0) ?? 0;
  if (ch >= 'a' && ch <= 'z') return 100 + code;
  if (ch >= '0' && ch <= '9') return 300 + code;
  return 1000 + code;
}

/** True when every word of the query appears in the folded haystack. */
export function matchesQuery(haystackFolded: string, queryFolded: string): boolean {
  if (!queryFolded) return true;
  for (const token of queryFolded.split(' ')) {
    if (token && !haystackFolded.includes(token)) return false;
  }
  return true;
}

/** Clean display text: trims, collapses spaces, removes invisible marks. */
export function cleanText(input: string): string {
  return input.replace(/[​‎‏‪-‮⁦-⁩﻿]/g, '').replace(/\s+/g, ' ').trim();
}
