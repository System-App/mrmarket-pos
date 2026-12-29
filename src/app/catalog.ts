import { signal } from '@preact/signals';
import { barcodeVariants } from '../core/barcode';
import { matchesQuery, normalizeForSearch } from '../core/text';
import { db } from '../db/db';
import type { Barcode, Category, Product } from '../db/types';

// In-memory copy of products, barcodes and categories for instant scanning and
// search. The database stays the source of truth; every change refreshes here.

const products = new Map<string, Product>();
const barcodes = new Map<string, Barcode>();
const byProduct = new Map<string, Barcode[]>();
export const categories = signal<Category[]>([]);
export const catalogVersion = signal(0);

function indexBarcode(b: Barcode): void {
  barcodes.set(b.code, b);
  const list = byProduct.get(b.productId) ?? [];
  if (!list.some((x) => x.code === b.code)) list.push(b);
  byProduct.set(b.productId, list);
}

export async function loadCatalog(): Promise<void> {
  const [ps, bs, cs] = await Promise.all([db.products.toArray(), db.barcodes.toArray(), db.categories.orderBy('order').toArray()]);
  products.clear();
  barcodes.clear();
  byProduct.clear();
  for (const p of ps) products.set(p.id, p);
  for (const b of bs) indexBarcode(b);
  categories.value = cs;
  catalogVersion.value++;
}

export async function refreshProducts(ids: Iterable<string>): Promise<void> {
  for (const id of new Set(ids)) {
    const p = await db.products.get(id);
    if (p) products.set(id, p);
    else products.delete(id);
    for (const b of byProduct.get(id) ?? []) barcodes.delete(b.code);
    byProduct.delete(id);
    for (const b of await db.barcodes.where('productId').equals(id).toArray()) indexBarcode(b);
  }
  catalogVersion.value++;
}

export async function refreshCategories(): Promise<void> {
  categories.value = await db.categories.orderBy('order').toArray();
  catalogVersion.value++;
}

export function getProduct(id: string): Product | undefined {
  return products.get(id);
}

export function barcodesOf(productId: string): Barcode[] {
  return byProduct.get(productId) ?? [];
}

export function lookupBarcode(raw: string): { product: Product; barcode: Barcode } | null {
  for (const code of barcodeVariants(raw)) {
    const barcode = barcodes.get(code);
    const product = barcode ? products.get(barcode.productId) : undefined;
    if (barcode && product) return { product, barcode };
  }
  return null;
}

export function allProducts(): Product[] {
  return [...products.values()];
}

export function searchProducts(query: string, limit = 50, includeInactive = false): Product[] {
  const q = normalizeForSearch(query);
  const out: Product[] = [];
  const digits = /^\d{3,}$/.test(q);
  for (const p of products.values()) {
    if (!includeInactive && !p.active) continue;
    let hit = matchesQuery(p.nameNorm, q);
    if (!hit && digits) hit = (byProduct.get(p.id) ?? []).some((b) => b.code.includes(q));
    if (hit) {
      out.push(p);
      if (out.length >= limit * 4) break;
    }
  }
  // Names that start with the query first, then shorter names.
  return out
    .sort((a, b) => Number(!b.nameNorm.startsWith(q)) - Number(!a.nameNorm.startsWith(q)) || a.name.length - b.name.length)
    .slice(0, limit);
}

export function quickProducts(categoryId: string | null): Product[] {
  return [...products.values()]
    .filter((p) => p.active && p.quick && (categoryId === null || p.categoryId === categoryId))
    .sort((a, b) => a.quickOrder - b.quickOrder);
}

export function categoryOf(id: string | null): Category | undefined {
  return id ? categories.value.find((c) => c.id === id) : undefined;
}
