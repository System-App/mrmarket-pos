import type { Product } from '../../db/types';
import { categories } from '../catalog';
import { ProductIcon } from '../icons';

export function categoryColor(id: string | null): string {
  return categories.value.find((c) => c.id === id)?.color ?? '#5D6D7E';
}

export function categoryIcon(id: string | null): string | null {
  return categories.value.find((c) => c.id === id)?.icon ?? null;
}

export function ProductBadge({ product, size = 42 }: { product: Pick<Product, 'color' | 'categoryId' | 'image' | 'icon'>; size?: number }) {
  return (
    <span class="pi" style={{ background: product.color ?? categoryColor(product.categoryId), width: size, height: size }}>
      {product.image ? <img src={product.image} alt="" /> : <ProductIcon name={product.icon ?? categoryIcon(product.categoryId)} size={Math.round(size * 0.5)} />}
    </span>
  );
}
