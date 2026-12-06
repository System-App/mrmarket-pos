import { formatIQD as iqd } from '../core/money';
import { checkBarcode, isInternalBarcode, makeInternalBarcode } from '../core/barcode';
import { cleanText, normalizeForSearch } from '../core/text';
import { db, newId, nextNumber } from './db';
import { assertInt, audit, fail, put, remove, type Actor } from './common';
import type { Barcode, Product, StockMove, Unit } from './types';

export interface ProductInput {
  name: string;
  categoryId: string | null;
  price: number;
  cost: number;
  unit: Unit;
  minStockMilli: number;
  expiry: string | null;
  quick: boolean;
  icon: string | null;
  color: string | null;
  image: string | null;
  active: boolean;
}

export interface BarcodeInput {
  code: string;
  packSize: number;
  packPrice: number | null;
}

function validateProduct(input: ProductInput): void {
  if (!cleanText(input.name)) fail('name', 'ناوی کاڵا پێویستە');
  assertInt(input.price, 'نرخی فرۆشتن');
  assertInt(input.cost, 'نرخی کڕین');
  assertInt(input.minStockMilli, 'کەمترین ئاست');
  if (input.unit !== 'pc' && input.unit !== 'kg') fail('unit', 'یەکە هەڵەیە');
  if (input.expiry !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiry)) fail('expiry', 'بەرواری بەسەرچوون هەڵەیە');
}

async function validateBarcode(b: BarcodeInput, ignoreProductId?: string): Promise<Barcode> {
  const check = checkBarcode(b.code);
  if (!check.ok) {
    fail('barcode', check.reason === 'checksum' ? `بارکۆدی ${b.code} هەڵە خوێندراوەتەوە (ژمارەی پشکنین ناگونجێت)` : 'بارکۆد هەڵەیە');
  }
  if (!Number.isSafeInteger(b.packSize) || b.packSize < 1 || b.packSize > 10000) fail('pack', 'ژمارەی دانەی پاکەت هەڵەیە');
  if (b.packPrice !== null) assertInt(b.packPrice, 'نرخی پاکەت');
  const existing = await db.barcodes.get(check.code);
  if (existing && existing.productId !== ignoreProductId) {
    const other = await db.products.get(existing.productId);
    fail('duplicate', `ئەم بارکۆدە پێشتر بۆ «${other?.name ?? 'کاڵایەکی تر'}» تۆمار کراوە`);
  }
  return {
    code: check.code,
    productId: '',
    packSize: b.packSize,
    packPrice: b.packSize === 1 ? null : b.packPrice,
    internal: isInternalBarcode(check.code),
    createdAt: Date.now(),
  };
}

export async function createProduct(
  input: ProductInput,
  barcodes: BarcodeInput[],
  /** null = stock not entered (the product stays untracked). */
  initialStockMilli: number | null,
  actor: Actor,
): Promise<Product> {
  validateProduct(input);
  if (initialStockMilli !== null && (!Number.isSafeInteger(initialStockMilli) || initialStockMilli < 0)) fail('stock', 'بڕی کۆگا هەڵەیە');
  const now = Date.now();
  const product: Product = {
    id: newId(),
    name: cleanText(input.name),
    nameNorm: normalizeForSearch(input.name),
    categoryId: input.categoryId,
    price: input.price,
    cost: input.cost,
    unit: input.unit,
    stockMilli: initialStockMilli ?? 0,
    stockTracked: initialStockMilli !== null,
    minStockMilli: input.minStockMilli,
    expiry: input.expiry,
    active: input.active,
    quick: input.quick,
    quickOrder: now,
    icon: input.icon,
    color: input.color,
    image: input.image,
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction('rw', [db.products, db.barcodes, db.stockMoves, db.audit, db.outbox], async () => {
    const seen = new Set<string>();
    const rows: Barcode[] = [];
    for (const b of barcodes) {
      const row = await validateBarcode(b);
      if (seen.has(row.code)) fail('duplicate', 'یەک بارکۆد دوو جار نووسراوە');
      seen.add(row.code);
      rows.push({ ...row, productId: product.id });
    }
    await put(db.products, product);
    for (const row of rows) await put(db.barcodes, row);
    if (initialStockMilli !== null && initialStockMilli > 0) {
      const move: StockMove = {
        id: newId(),
        productId: product.id,
        deltaMilli: initialStockMilli,
        type: 'initial',
        refId: null,
        at: now,
        userId: actor.id,
        unitCost: input.cost || null,
      };
      await put(db.stockMoves, move);
    }
    await audit(actor, 'product_create', `کاڵای «${product.name}» زیاد کرا`, {
      productId: product.id,
      price: product.price,
      barcodes: rows.map((r) => r.code),
    });
  });
  return product;
}

export async function updateProduct(id: string, input: ProductInput, actor: Actor): Promise<Product> {
  validateProduct(input);
  let updated!: Product;
  await db.transaction('rw', [db.products, db.audit, db.outbox], async () => {
    const before = await db.products.get(id);
    if (!before) fail('missing', 'کاڵا نەدۆزرایەوە');
    updated = {
      ...before,
      name: cleanText(input.name),
      nameNorm: normalizeForSearch(input.name),
      categoryId: input.categoryId,
      price: input.price,
      cost: input.cost,
      unit: before.unit, // the unit cannot change once stock and sales exist
      minStockMilli: input.minStockMilli,
      expiry: input.expiry,
      quick: input.quick,
      quickOrder: input.quick && !before.quick ? Date.now() : before.quickOrder,
      icon: input.icon,
      color: input.color,
      image: input.image,
      active: input.active,
      updatedAt: Date.now(),
    };
    await put(db.products, updated);
    if (before.price !== updated.price) {
      await audit(actor, 'price_change', `نرخی «${updated.name}» گۆڕدرا: ${iqd(before.price)} ← ${iqd(updated.price)}`, {
        productId: id,
        before: before.price,
        after: updated.price,
      });
    }
    if (before.cost !== updated.cost) {
      await audit(actor, 'cost_change', `نرخی کڕینی «${updated.name}» گۆڕدرا`, { productId: id, before: before.cost, after: updated.cost });
    }
    if (before.name !== updated.name || before.active !== updated.active) {
      await audit(actor, 'product_update', `زانیاریی «${updated.name}» گۆڕدرا`, {
        productId: id,
        before: { name: before.name, active: before.active },
        after: { name: updated.name, active: updated.active },
      });
    }
  });
  return updated;
}

export async function addBarcode(productId: string, b: BarcodeInput, actor: Actor): Promise<Barcode> {
  let row!: Barcode;
  await db.transaction('rw', [db.products, db.barcodes, db.audit, db.outbox], async () => {
    const product = await db.products.get(productId);
    if (!product) fail('missing', 'کاڵا نەدۆزرایەوە');
    if (product.unit === 'kg' && b.packSize !== 1) fail('pack', 'کاڵای کیلۆیی پاکەتی نییە');
    row = { ...(await validateBarcode(b, productId)), productId };
    await put(db.barcodes, row);
    await audit(actor, 'barcode_add', `بارکۆدی ${row.code} بۆ «${product.name}» زیاد کرا`, { productId, code: row.code, packSize: row.packSize });
  });
  return row;
}

export async function removeBarcode(code: string, actor: Actor): Promise<void> {
  await db.transaction('rw', [db.products, db.barcodes, db.audit, db.outbox], async () => {
    const row = await db.barcodes.get(code);
    if (!row) return;
    const product = await db.products.get(row.productId);
    await remove(db.barcodes, code);
    await audit(actor, 'barcode_remove', `بارکۆدی ${code} لە «${product?.name ?? ''}» لابرا`, { productId: row.productId, code });
  });
}

/** Next unused internal barcode (prefix 20, in-store range). */
export async function nextInternalBarcode(): Promise<string> {
  return db.transaction('rw', [db.meta, db.barcodes], async () => {
    for (let i = 0; i < 1000; i++) {
      const code = makeInternalBarcode(await nextNumber('internalBarcode'));
      if (!(await db.barcodes.get(code))) return code;
    }
    fail('exhausted', 'بارکۆدی ناوخۆیی دروست نەکرا');
  });
}

export interface ScanResult {
  product: Product;
  barcode: Barcode;
}

export async function findByBarcode(code: string): Promise<ScanResult | null> {
  const check = checkBarcode(code);
  if (!check.ok) return null;
  const barcode = await db.barcodes.get(check.code);
  if (!barcode) return null;
  const product = await db.products.get(barcode.productId);
  if (!product) return null;
  return { product, barcode };
}

/** Price of one scanned unit (a piece, a kg, or a whole pack). */
export function unitPriceFor(product: Product, barcode: Barcode | null): number {
  if (!barcode || barcode.packSize === 1) return product.price;
  return barcode.packPrice ?? product.price * barcode.packSize;
}

export async function setQuickOrder(ids: string[], actor: Actor): Promise<void> {
  await db.transaction('rw', [db.products, db.audit, db.outbox], async () => {
    let order = 1;
    for (const id of ids) {
      const p = await db.products.get(id);
      if (p) await put(db.products, { ...p, quickOrder: order++, updatedAt: Date.now() });
    }
    await audit(actor, 'quick_order', 'ڕیزبەندیی دوگمە خێراکان گۆڕدرا');
  });
}
