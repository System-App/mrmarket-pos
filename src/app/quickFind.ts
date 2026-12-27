import { signal } from '@preact/signals';
import { letterOrder, lightNormalize, normalizeForSearch } from '../core/text';
import { db } from '../db/db';
import type { Product } from '../db/types';

// Finding a product without a barcode on the sale screen: the tiles most sold
// lately come first, letter keys narrow them down without the touch keyboard,
// and typing works too.

/** The search shows only when there are more tiles than fit at a glance. */
export const SEARCH_FROM = 12;

interface Words {
  name: string;
  /** Words folded for forgiving search (ڕ = ر, ێ = ی, no ئ). */
  fold: string[];
  /** The same words with every Kurdish letter kept apart, for the letter keys. */
  light: string[];
}

/** Anything that is not part of a word: spaces, brackets, dashes, dots. */
const BETWEEN_WORDS = /[^\p{L}\p{N}\p{M}]+/u;

function splitWords(text: string): string[] {
  return lightNormalize(text).split(BETWEEN_WORDS).filter(Boolean);
}

const wordsCache = new Map<string, Words>();

function wordsOf(p: Product): Words {
  const hit = wordsCache.get(p.id);
  if (hit && hit.name === p.name) return hit;
  // Folded word by word, so both lists stay aligned.
  const light = splitWords(p.name);
  const next = { name: p.name, light, fold: light.map((w) => normalizeForSearch(w)) };
  wordsCache.set(p.id, next);
  return next;
}

/**
 * How well a name fits the query: 0 its first word starts with it, 1 another
 * word does, 2 it is inside a word, null no match. Every word of the query has
 * to fit; the name ranks by its weakest fit.
 */
export function matchRank(p: Product, query: string): number | null {
  const tokens = splitWords(query);
  if (tokens.length === 0) return 0;
  const w = wordsOf(p);
  let rank = 0;
  for (let i = 0; i < tokens.length; i++) {
    const light = tokens[i];
    const fold = normalizeForSearch(light);
    const startsAt = (k: number) => (fold !== '' && w.fold[k].startsWith(fold)) || w.light[k].startsWith(light);
    let fit: number;
    if (i === 0 && w.light.length > 0 && startsAt(0)) fit = 0;
    else if (w.light.some((_, k) => startsAt(k))) fit = 1;
    else if (fold.length >= 2 && w.fold.some((x) => x.includes(fold))) fit = 2;
    else return null;
    rank = Math.max(rank, fit);
  }
  return rank;
}

/** The tiles that fit the query, best first; most sold first within the same fit. */
export function findQuick(list: Product[], query: string, usage: ReadonlyMap<string, number>): Product[] {
  const scored: { p: Product; rank: number; used: number }[] = [];
  for (const p of list) {
    const rank = matchRank(p, query);
    if (rank !== null) scored.push({ p, rank, used: usage.get(p.id) ?? 0 });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || b.used - a.used || a.p.quickOrder - b.p.quickOrder || a.p.name.localeCompare(b.p.name))
    .map((x) => x.p);
}

/**
 * The letters that can come next: tapping one always leaves at least one
 * tile. With an empty query these are the first letters of the words in the
 * names, so "س" also finds «نانی سەمون».
 */
export function nextLetters(list: Product[], query: string): string[] {
  const tokens = splitWords(query);
  // After a space the next word starts; otherwise the last word goes on.
  const last = /\s$/.test(query) || tokens.length === 0 ? '' : tokens.pop()!;
  const counts = new Map<string, number>();
  for (const p of list) {
    if (tokens.length && matchRank(p, tokens.join(' ')) === null) continue;
    const seen = new Set<string>();
    for (const word of wordsOf(p).light) {
      if (word.length > last.length && word.startsWith(last)) seen.add(word[last.length]);
    }
    for (const ch of seen) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  return [...counts.keys()].sort((a, b) => letterOrder(a) - letterOrder(b));
}

/** Removes the last letter of the query (and a space left before it). */
export function dropLastLetter(query: string): string {
  const chars = Array.from(query.trimEnd());
  chars.pop();
  return chars.join('').trimEnd();
}

// ---------------------------------------------------------------- usage

/** How many times each product was sold in the last 30 days. */
export const quickUsage = signal<ReadonlyMap<string, number>>(new Map());
let usageAt = 0;

/**
 * Counts sales per product from the stock ledger, at most once an hour. The
 * order changes only when the sale screen opens, never under a cashier's
 * finger.
 */
export async function refreshQuickUsage(force = false): Promise<void> {
  if (!force && Date.now() - usageAt < 60 * 60_000) return;
  usageAt = Date.now();
  const since = Date.now() - 30 * 86_400_000;
  const counts = new Map<string, number>();
  try {
    await db.stockMoves
      .where('at')
      .aboveOrEqual(since)
      .each((m) => {
        if (m.type === 'sale') counts.set(m.productId, (counts.get(m.productId) ?? 0) + 1);
      });
    quickUsage.value = counts;
  } catch {
    usageAt = 0; // try again next time
  }
}
