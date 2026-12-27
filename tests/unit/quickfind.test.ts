import { describe, expect, it } from 'vitest';
import { dropLastLetter, findQuick, matchRank, nextLetters } from '../../src/app/quickFind';
import { lightNormalize, normalizeForSearch } from '../../src/core/text';
import type { Product } from '../../src/db/types';

let order = 0;
function p(name: string): Product {
  order++;
  return { id: `p${order}`, name, nameNorm: normalizeForSearch(name), quickOrder: order, quick: true, active: true } as unknown as Product;
}

const bread = p('نانی سەمون');
const tannur = p('نانی تەنوور');
const tomato = p('تەماتە');
const egg = p('هێلکە (دانە)');
const bag = p('کیسەی نایلۆن');
const cup = p('پەرداخی کاغەز');
const flour = p('ئاردی سپی');
const oil = p('ڕۆنی خواردن');
const pepsi = p('Pepsi 330ml');
const all = [bread, tannur, tomato, egg, bag, cup, flour, oil, pepsi];
const none = new Map<string, number>();

describe('quick product finder', () => {
  it('keeps Kurdish letters apart in the light fold', () => {
    expect(lightNormalize('ڕۆن')).toBe('ڕۆن');
    expect(lightNormalize('كيسه‌ی')).toBe('کیسهی');
    expect(lightNormalize('ھێلکە')).toBe('هێلکە');
  });

  it('offers the first letters of every word, in alphabet order', () => {
    const letters = nextLetters(all, '');
    expect(letters).toEqual(['ئ', 'پ', 'ت', 'خ', 'د', 'ڕ', 'س', 'ک', 'ن', 'ه', 'p', '3']);
    expect(letters).not.toContain('(');
  });

  it('narrows letter by letter, never to an empty list', () => {
    expect(findQuick(all, 'ن', none).map((x) => x.name)).toEqual(['نانی سەمون', 'نانی تەنوور', 'کیسەی نایلۆن']);
    expect(nextLetters(all, 'ن')).toEqual(['ا']);
    expect(nextLetters(all, 'نا')).toEqual(['ن', 'ی']);
    for (const ch of nextLetters(all, 'نا')) expect(findQuick(all, 'نا' + ch, none).length).toBeGreaterThan(0);
  });

  it('finds a name by any of its words', () => {
    expect(findQuick(all, 'س', none).map((x) => x.name)).toEqual(['نانی سەمون', 'ئاردی سپی']);
    expect(findQuick(all, 'سەم', none)).toEqual([bread]);
    expect(findQuick(all, 'نانی تە', none)).toEqual([tannur]);
  });

  it('handles ئ and ڕ, and forgives Arabic keyboard spellings', () => {
    expect(findQuick(all, 'ئ', none)).toEqual([flour]);
    expect(findQuick(all, 'ئا', none)).toEqual([flour]);
    expect(findQuick(all, 'ڕ', none)).toEqual([oil]);
    expect(findQuick(all, 'رون', none)).toEqual([oil]);
    expect(findQuick(all, 'كيسه', none)).toEqual([bag]);
    expect(findQuick(all, 'pep', none)).toEqual([pepsi]);
  });

  it('finds a part inside a word only from two letters on, after word starts', () => {
    expect(matchRank(cup, 'داخ')).toBe(2);
    expect(findQuick(all, 'د', none).map((x) => x.name)).toEqual(['هێلکە (دانە)']);
  });

  it('puts the most sold first, and the first-word fit before others', () => {
    const usage = new Map([[tannur.id, 30], [bread.id, 5], [bag.id, 100]]);
    expect(findQuick(all, 'ن', usage).map((x) => x.name)).toEqual(['نانی تەنوور', 'نانی سەمون', 'کیسەی نایلۆن']);
    expect(findQuick(all, '', usage).slice(0, 3)).toEqual([bag, tannur, bread]);
  });

  it('removes the last letter', () => {
    expect(dropLastLetter('نان')).toBe('نا');
    expect(dropLastLetter('نانی س')).toBe('نانی');
    expect(dropLastLetter('ن')).toBe('');
    expect(dropLastLetter('')).toBe('');
  });
});
