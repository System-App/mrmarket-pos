import type { Product } from '../../db/types';
import { categories } from '../catalog';
import { ProductIcon } from '../icons';

export function categoryColor(id: string | null): string {
  return categories.value.find((c) => c.id === id)?.color ?? '#5D6D7E';
}

export function categoryIcon(id: string | null): string | null {
  return categories.value.find((c) => c.id === id)?.icon ?? null;
}

/**
 * A product's picture, or its icon on the category colour.
 * `soft` tints the background instead of filling it, for long lists where
 * a column of solid colour would shout.
 */
export function ProductBadge({
  product,
  size = 42,
  soft = false,
}: {
  product: Pick<Product, 'color' | 'categoryId' | 'image' | 'icon'>;
  size?: number;
  soft?: boolean;
}) {
  const color = product.color ?? categoryColor(product.categoryId);
  return (
    <span class={`pi ${soft && !product.image ? 'soft' : ''}`} style={{ '--c': color, width: size, height: size, borderRadius: Math.round(size * 0.3) }}>
      {product.image ? <img src={product.image} alt="" /> : <ProductIcon name={product.icon ?? categoryIcon(product.categoryId)} size={Math.round(size * 0.5)} />}
    </span>
  );
}
