import { computed, effect, signal } from '@preact/signals';
import { lineTotal, roundToStep } from '../core/money';
import { getMeta, setMeta } from '../db/db';
import { unitPriceFor } from '../db/products';
import type { Approval, Barcode, CartLine, Product } from '../db/types';
import { settings } from './state';

export const cart = signal<CartLine[]>([]);
/** Approvals collected while building the cart (discount, price change...). */
export const cartApprovals = signal<Approval[]>([]);
export const cartDiscount = signal(0);
export const lastAddedKey = signal<string | null>(null);
/** Set by typing "6*" before scanning: the next item is added 6 times. */
export const pendingMultiplier = signal<number | null>(null);

export const cartSubtotal = computed(() => cart.value.reduce((s, l) => s + l.total, 0));
export const cartTotal = computed(() => Math.max(0, cartSubtotal.value - cartDiscount.value));
export const cartCount = computed(() => cart.value.reduce((s, l) => s + (l.unit === 'kg' ? 1 : l.qtyMilli / 1000), 0));

/** Pieces (x1000) or grams of one product already in the cart, packs included. */
export function inCartMilli(productId: string): number {
  return cart.value.reduce((s, l) => (l.productId === productId ? s + l.qtyMilli * (l.packSize || 1) : s), 0);
}

function key(): string {
  return crypto.randomUUID();
}

export function totalFor(unitPrice: number, qtyMilli: number, unit: CartLine['unit']): number {
  const raw = lineTotal(unitPrice, qtyMilli);
  const step = settings.value.sale.kgRoundStep;
  return unit === 'kg' && step > 0 ? roundToStep(raw, step) : raw;
}

/** Adds a scanned or tapped product. Same product + same pack size merges into one line. */
export function addToCart(product: Product, barcode: Barcode | null, qtyMilli?: number): CartLine {
  const packSize = barcode?.packSize ?? 1;
  const unitPrice = unitPriceFor(product, barcode);
  const multiplier = pendingMultiplier.value;
  pendingMultiplier.value = null;
  const qty = qtyMilli ?? (multiplier ? Math.round(multiplier * 1000) : 1000);

  const lines = cart.value;
  if (product.unit === 'pc') {
    const existing = lines.find((l) => l.productId === product.id && l.packSize === packSize && l.originalPrice === null && l.unitPrice === unitPrice);
    if (existing) {
      const q = existing.qtyMilli + qty;
      const updated = { ...existing, qtyMilli: q, total: totalFor(existing.unitPrice, q, 'pc') };
      // Move the line to the top so the cashier sees it changed.
      cart.value = [updated, ...lines.filter((l) => l.key !== existing.key)];
      lastAddedKey.value = updated.key;
      return updated;
    }
  }
  const line: CartLine = {
    key: key(),
    productId: product.id,
    name: packSize > 1 ? `${product.name} (${packSize} دانە)` : product.name,
    barcode: barcode?.code ?? null,
    unit: product.unit,
    packSize,
    qtyMilli: qty,
    unitPrice,
    total: totalFor(unitPrice, qty, product.unit),
    unitCost: product.cost * packSize,
    originalPrice: null,
    note: null,
  };
  cart.value = [line, ...lines];
  lastAddedKey.value = line.key;
  return line;
}

export function addOpenPrice(name: string, amount: number): CartLine {
  const line: CartLine = {
    key: key(),
    productId: null,
    name: name.trim() || 'کاڵای گشتی',
    barcode: null,
    unit: 'pc',
    packSize: 1,
    qtyMilli: 1000,
    unitPrice: amount,
    total: amount,
    unitCost: 0,
    originalPrice: null,
    note: null,
  };
  cart.value = [line, ...cart.value];
  lastAddedKey.value = line.key;
  return line;
}

export function setLineQty(lineKey: string, qtyMilli: number): void {
  cart.value = cart.value.map((l) => (l.key === lineKey ? { ...l, qtyMilli, total: totalFor(l.unitPrice, qtyMilli, l.unit) } : l));
}

export function setLinePrice(lineKey: string, price: number): void {
  cart.value = cart.value.map((l) =>
    l.key === lineKey ? { ...l, unitPrice: price, originalPrice: l.originalPrice ?? l.unitPrice, total: totalFor(price, l.qtyMilli, l.unit) } : l,
  );
}

export function removeLine(lineKey: string): CartLine | undefined {
  const line = cart.value.find((l) => l.key === lineKey);
  cart.value = cart.value.filter((l) => l.key !== lineKey);
  if (cart.value.length === 0) cartDiscount.value = 0;
  return line;
}

export function clearCart(): void {
  cart.value = [];
  cartApprovals.value = [];
  cartDiscount.value = 0;
  pendingMultiplier.value = null;
  lastAddedKey.value = null;
}

export function replaceCart(lines: CartLine[]): void {
  cart.value = lines;
  cartApprovals.value = [];
  cartDiscount.value = 0;
}

// ---------- Persistence (survives power cuts and restarts) ----------

const CART_KEY = 'currentCart';
let restoring = true;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export async function restoreCart(): Promise<void> {
  const saved = await getMeta<{ lines: CartLine[]; discount: number }>(CART_KEY);
  if (saved?.lines?.length) {
    cart.value = saved.lines;
    cartDiscount.value = saved.discount ?? 0;
  }
  restoring = false;
}

effect(() => {
  const lines = cart.value;
  const discount = cartDiscount.value;
  if (restoring) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void setMeta(CART_KEY, { lines, discount }), 150);
});
