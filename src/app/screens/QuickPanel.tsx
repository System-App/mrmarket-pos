import { useEffect, useRef, useState } from 'preact/hooks';
import { Delete, LayoutGrid, Search, SearchX, X } from 'lucide-preact';
import type { Product } from '../../db/types';
import { catalogVersion, categories, quickProducts } from '../catalog';
import { dropLastLetter, findQuick, nextLetters, quickUsage, refreshQuickUsage, SEARCH_FROM } from '../quickFind';
import { has } from '../session';
import { ProductIcon } from '../icons';
import { categoryColor, categoryIcon } from '../components/ProductBadge';
import { Empty, Money, Num } from '../components/ui';

/**
 * The tiles for products without a barcode. With many of them, a search row
 * and letter keys sit on top: tap the first letter of any word in the name
 * (no touch keyboard needed), or tap the field and type. The tiles most sold
 * in the last 30 days come first.
 */
export function QuickPanel({ onPick, cartEmpty }: { onPick: (p: Product) => void; cartEmpty: boolean }) {
  catalogVersion.value; // re-render when products change
  const usage = quickUsage.value;
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => void refreshQuickUsage(), []);
  // A finished sale (the cart emptied) starts the next customer with a clean panel.
  useEffect(() => {
    if (cartEmpty) setQuery('');
  }, [cartEmpty]);

  const all = quickProducts(null);
  const cats = categories.value.filter((c) => all.some((p) => p.categoryId === c.id));
  const searchable = all.length > SEARCH_FROM;
  const pool = category ? all.filter((p) => p.categoryId === category) : all;
  const shown = findQuick(pool, searchable ? query : '', usage);
  const letters = searchable ? nextLetters(pool, query) : [];

  function pick(p: Product) {
    onPick(p);
  }

  if (all.length === 0) {
    return (
      <div class="quick-area">
        <Empty icon={<LayoutGrid size={44} />} title="هیچ دوگمەیەکی خێرا نییە" text={has('editProduct') ? 'لە بەشی کاڵاکان، «دوگمەی خێرا» بۆ کاڵا بێ بارکۆدەکان هەڵبکە' : undefined} />
      </div>
    );
  }

  return (
    <div class={`quick-area${searchable ? ' finding' : ''}`}>
      {searchable ? (
        <>
          <div class="qf-bar">
            <label class={`qf-search${query ? ' on' : ''}`}>
              <Search size={18} />
              <input
                ref={inputRef}
                value={query}
                placeholder={`گەڕان لە ${all.length} کاڵای بێ بارکۆد…`}
                aria-label="گەڕانی کاڵای بێ بارکۆد"
                onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => {
                  // Enter takes the first tile; the query stays selected for the next one.
                  if (e.key === 'Enter' && query.trim() && shown.length > 0) {
                    e.preventDefault();
                    pick(shown[0]);
                    inputRef.current?.select();
                  }
                }}
              />
              {query && (
                <>
                  <span class="qf-count">
                    <Num>{shown.length}</Num>
                  </span>
                  <button type="button" class="qf-clear" aria-label="سڕینەوەی گەڕان" onMouseDown={(e) => e.preventDefault()} onClick={() => setQuery('')}>
                    <X size={16} />
                  </button>
                </>
              )}
            </label>
            {cats.length > 1 && (
              <select class="select qf-cat" aria-label="پۆل" value={category ?? ''} onChange={(e) => setCategory((e.target as HTMLSelectElement).value || null)}>
                <option value="">هەموو پۆلەکان</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {/* Keys never take the focus, so the scan field keeps it. */}
          <div class="qf-letters" role="toolbar" aria-label="پیتی یەکەمی ناو" onMouseDown={(e) => e.preventDefault()}>
            {query && (
              <button type="button" class="qf-key back" aria-label="سڕینەوەی دوا پیت" onClick={() => setQuery((q) => dropLastLetter(q))}>
                <Delete size={18} />
              </button>
            )}
            {letters.map((ch) => (
              <button type="button" key={ch} class="qf-key" onClick={() => setQuery((q) => q + ch)}>
                {ch}
              </button>
            ))}
          </div>
        </>
      ) : (
        cats.length > 1 && (
          <div class="cat-tabs">
            <button class={category === null ? 'active' : ''} onClick={() => setCategory(null)}>
              هەموو
            </button>
            {cats.map((c) => (
              <button key={c.id} class={category === c.id ? 'active' : ''} onClick={() => setCategory(c.id)}>
                {c.name}
              </button>
            ))}
          </div>
        )
      )}
      {shown.length === 0 ? (
        <div class="qf-none">
          <SearchX size={34} />
          <div>
            هیچ کاڵایەک بە «<bdi>{query}</bdi>» نییە
          </div>
          <button type="button" class="btn soft sm" onClick={() => setQuery('')}>
            سڕینەوەی گەڕان
          </button>
        </div>
      ) : (
        <div class="quick-grid">
          {shown.map((p) => (
            <button key={p.id} class="quick-btn" style={{ '--c': p.color ?? categoryColor(p.categoryId) }} onClick={() => pick(p)}>
              <span class="qi">{p.image ? <img src={p.image} alt="" /> : <ProductIcon name={p.icon ?? categoryIcon(p.categoryId)} size={24} />}</span>
              <span class="qn">{p.name}</span>
              <span class="qp">
                <Money value={p.price} />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
