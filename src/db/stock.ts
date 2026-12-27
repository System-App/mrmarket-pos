import { businessDateOf, type WorkSchedule } from '../core/businessDay';
import { db, newId, nextNumber } from './db';
import { assertInt, audit, fail, put, type Actor } from './common';
import type { CountLine, Product, ReceiptLine, StockCount, StockReceipt } from './types';

/** Weighted average cost after receiving `qty` at `unitCost`. */
export function averageCost(oldStockMilli: number, oldCost: number, addMilli: number, unitCost: number): number {
  if (oldStockMilli <= 0 || oldCost <= 0) return unitCost;
  return Math.round((oldStockMilli * oldCost + addMilli * unitCost) / (oldStockMilli + addMilli));
}

/** Keeps the nearest expiry date of what is on the shelf. */
export function nextExpiry(product: Pick<Product, 'stockMilli' | 'expiry'>, incoming: string | null): string | null {
  if (!incoming) return product.expiry;
  if (product.stockMilli <= 0 || !product.expiry) return incoming;
  return incoming < product.expiry ? incoming : product.expiry;
}

export async function receiveStock(lines: ReceiptLine[], supplier: string, note: string, actor: Actor, schedule: WorkSchedule): Promise<StockReceipt> {
  if (lines.length === 0) fail('empty', 'هیچ کاڵایەک نییە');
  for (const l of lines) {
    if (!Number.isSafeInteger(l.qtyMilli) || l.qtyMilli <= 0) fail('qty', `بڕی «${l.name}» هەڵەیە`);
    if (l.unitCost !== null) assertInt(l.unitCost, 'نرخی کڕین');
  }
  const now = Date.now();
  let receipt!: StockReceipt;
  await db.transaction('rw', [db.meta, db.receipts, db.products, db.stockMoves, db.audit, db.outbox], async () => {
    receipt = {
      id: newId(),
      number: await nextNumber('receipt'),
      at: now,
      businessDate: businessDateOf(now, schedule),
      userId: actor.id,
      userName: actor.name,
      supplier: supplier.trim(),
      lines,
      totalCost: lines.reduce((s, l) => s + (l.unitCost ? Math.round((l.unitCost * l.qtyMilli) / 1000) : 0), 0),
      note: note.trim(),
    };
    await put(db.receipts, receipt);
    for (const l of lines) {
      const p = await db.products.get(l.productId);
      if (!p) fail('missing', `«${l.name}» نەدۆزرایەوە`);
      const cost = l.unitCost !== null ? averageCost(p.stockMilli, p.cost, l.qtyMilli, l.unitCost) : p.cost;
      await put(db.products, { ...p, stockMilli: p.stockMilli + l.qtyMilli, stockTracked: true, cost, expiry: nextExpiry(p, l.expiry), updatedAt: now });
      await put(db.stockMoves, {
        id: newId(),
        productId: p.id,
        deltaMilli: l.qtyMilli,
        type: 'receive',
        refId: receipt.id,
        at: now,
        userId: actor.id,
        unitCost: l.unitCost,
      });
    }
    await audit(actor, 'stock_receive', `وەرگرتنی کاڵا ژمارە ${receipt.number} (${lines.length} جۆر)`, { receiptId: receipt.id });
  });
  return receipt;
}

export async function recordDamage(productId: string, qtyMilli: number, note: string, actor: Actor): Promise<void> {
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0) fail('qty', 'بڕ هەڵەیە');
  const now = Date.now();
  await db.transaction('rw', [db.products, db.stockMoves, db.audit, db.outbox], async () => {
    const p = await db.products.get(productId);
    if (!p) fail('missing', 'کاڵا نەدۆزرایەوە');
    await put(db.products, { ...p, stockMilli: p.stockMilli - qtyMilli, updatedAt: now });
    await put(db.stockMoves, { id: newId(), productId, deltaMilli: -qtyMilli, type: 'damage', refId: null, at: now, userId: actor.id, unitCost: p.cost || null });
    await audit(actor, 'stock_damage', `«${p.name}» وەک تێکچوو لە کۆگا دەرکرا`, { productId, qtyMilli, note });
  });
}

export async function startCount(actor: Actor): Promise<StockCount> {
  const open = await db.counts.where('status').equals('open').first();
  if (open) return open;
  const count: StockCount = {
    id: newId(),
    createdAt: Date.now(),
    userId: actor.id,
    userName: actor.name,
    status: 'open',
    lines: [],
    appliedAt: null,
    appliedBy: null,
  };
  await db.transaction('rw', [db.counts, db.outbox], () => put(db.counts, count));
  return count;
}

/** Sets the counted quantity of a product. The system quantity is captured at the moment of counting. */
export async function setCountLine(countId: string, product: Product, countedMilli: number): Promise<StockCount> {
  if (!Number.isSafeInteger(countedMilli) || countedMilli < 0) fail('qty', 'بڕ هەڵەیە');
  let next!: StockCount;
  await db.transaction('rw', [db.counts, db.products, db.outbox], async () => {
    const count = await db.counts.get(countId);
    if (!count || count.status !== 'open') fail('count', 'ئەم ژماردنە کراوە نییە');
    const fresh = await db.products.get(product.id);
    const line: CountLine = {
      productId: product.id,
      name: product.name,
      unit: product.unit,
      expectedMilli: fresh?.stockMilli ?? 0,
      countedMilli,
    };
    const lines = count.lines.filter((l) => l.productId !== product.id);
    lines.unshift(line);
    next = { ...count, lines };
    await put(db.counts, next);
  });
  return next;
}

export async function removeCountLine(countId: string, productId: string): Promise<void> {
  await db.transaction('rw', [db.counts, db.outbox], async () => {
    const count = await db.counts.get(countId);
    if (!count || count.status !== 'open') return;
    await put(db.counts, { ...count, lines: count.lines.filter((l) => l.productId !== productId) });
  });
}

/** Applies differences. Sales made after a line was counted are kept, because only the difference is applied. */
export async function applyCount(countId: string, actor: Actor): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', [db.counts, db.products, db.stockMoves, db.audit, db.outbox], async () => {
    const count = await db.counts.get(countId);
    if (!count || count.status !== 'open') fail('count', 'ئەم ژماردنە کراوە نییە');
    let changed = 0;
    for (const l of count.lines) {
      const delta = l.countedMilli - l.expectedMilli;
      const p = await db.products.get(l.productId);
      if (!p) continue;
      if (delta === 0) {
        if (!p.stockTracked) await put(db.products, { ...p, stockTracked: true, updatedAt: now });
        continue;
      }
      changed++;
      await put(db.products, { ...p, stockMilli: p.stockMilli + delta, stockTracked: true, updatedAt: now });
      await put(db.stockMoves, { id: newId(), productId: p.id, deltaMilli: delta, type: 'count', refId: count.id, at: now, userId: actor.id, unitCost: p.cost || null });
    }
    const applied: StockCount = { ...count, status: 'applied', appliedAt: now, appliedBy: actor.name };
    await put(db.counts, applied);
    await audit(actor, 'stock_count', `ژماردنی کۆگا جێبەجێ کرا (${changed} جیاوازی)`, { countId, lines: count.lines.length, changed });
  });
}

export async function cancelCount(countId: string, actor: Actor): Promise<void> {
  await db.transaction('rw', [db.counts, db.audit, db.outbox], async () => {
    const count = await db.counts.get(countId);
    if (!count || count.status !== 'open') return;
    const cancelled: StockCount = { ...count, status: 'cancelled' };
    await put(db.counts, cancelled);
    await audit(actor, 'stock_count_cancel', 'ژماردنی کۆگا هەڵوەشێنرایەوە', { countId });
  });
}

/**
 * Sets a product's stock to what is on the shelf now, from the product window
 * (for products added in a hurry at the till, or a quick correction). The
 * difference is recorded as an adjustment, so the stock history and the
 * integrity check stay right, and the product counts as counted from now on.
 */
export async function setStock(productId: string, countedMilli: number, actor: Actor): Promise<Product> {
  if (!Number.isSafeInteger(countedMilli) || countedMilli < 0) fail('qty', 'بڕ هەڵەیە');
  const now = Date.now();
  let saved!: Product;
  await db.transaction('rw', [db.products, db.stockMoves, db.audit, db.outbox], async () => {
    const p = await db.products.get(productId);
    if (!p) fail('missing', 'کاڵا نەدۆزرایەوە');
    if (p.unit === 'pc' && countedMilli % 1000 !== 0) fail('qty', 'ژمارەی دانە دەبێت ژمارەی تەواو بێت');
    const delta = countedMilli - p.stockMilli;
    saved = { ...p, stockMilli: countedMilli, stockTracked: true, updatedAt: now };
    await put(db.products, saved);
    if (delta !== 0) {
      await put(db.stockMoves, { id: newId(), productId: p.id, deltaMilli: delta, type: 'adjust', refId: null, at: now, userId: actor.id, unitCost: p.cost || null });
    }
    const unit = p.unit === 'kg' ? 'کیلۆ' : 'دانە';
    const before = p.stockTracked ? `${p.stockMilli / 1000} ${unit}` : 'نەژمێردراو';
    await audit(actor, 'stock_set', `کۆگای «${p.name}» کرا بە ${countedMilli / 1000} ${unit} (پێشتر: ${before})`, {
      productId: p.id,
      beforeMilli: p.stockMilli,
      beforeTracked: p.stockTracked,
      afterMilli: countedMilli,
    });
  });
  return saved;
}
