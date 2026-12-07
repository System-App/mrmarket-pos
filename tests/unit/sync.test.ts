// The cloud copy must rebuild exactly the same data: a full copy plus the
// outbox entries recorded after it. This runs a realistic day with the outbox
// switched on, then replays it into an empty database and compares.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SCHEDULE } from '../../src/core/businessDay';
import { DATA_TABLES, db, DEFAULT_SETTINGS, resetDatabaseForTests, setMeta, tracking } from '../../src/db/db';
import { setupSystem, createUser, changePin } from '../../src/db/users';
import { createProduct, addBarcode } from '../../src/db/products';
import { completeSale, createReturn, logRemovedLine } from '../../src/db/sales';
import { openShift, closeShift } from '../../src/db/shifts';
import { createCustomer, recordPayment, writeOffDebt, addOpeningDebt, setCustomerFrozen } from '../../src/db/customers';
import { receiveStock, startCount, setCountLine, applyCount, recordDamage } from '../../src/db/stock';
import { createCategory, deleteCategory } from '../../src/db/categories';
import { holdCart, dropHeld } from '../../src/db/held';
import { buildBackup, parseBackup, restoreEnvelope } from '../../src/db/backup';
import { applyOutboxEntries } from '../../src/db/replay';
import { repairCounters } from '../../src/db/integrity';
import type { CartLine, OutboxEntry, Product } from '../../src/db/types';

const schedule = DEFAULT_SCHEDULE;
let n = 0;

beforeEach(() => {
  resetDatabaseForTests(`sync-${++n}-${Date.now()}`);
  tracking.active = true;
});
afterEach(() => {
  tracking.active = false;
});

function line(p: Product, qty: number): CartLine {
  return { key: crypto.randomUUID(), productId: p.id, name: p.name, barcode: null, unit: 'pc', packSize: 1, qtyMilli: qty * 1000, unitPrice: p.price, total: p.price * qty, unitCost: p.cost, originalPrice: null, note: null };
}

async function dump(): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const t of DATA_TABLES) {
    let rows = await db.table(t).toArray();
    if (t === 'meta') rows = rows.filter((r: { key: string }) => !r.key.startsWith('counter:') && !['syncBase', 'syncFullDay', 'currentCart'].includes(r.key));
    out[t] = rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return out;
}

describe('cloud copy', () => {
  it('rebuilds the same data from a full copy plus the outbox after it', async () => {
    const { manager } = await setupSystem({ managerName: 'هیوا', pin: '4826', market: DEFAULT_SETTINGS.market, schedule });
    const actor = { id: manager.id, name: manager.name };
    const cola = await createProduct({ name: 'Cola', categoryId: null, price: 750, cost: 500, unit: 'pc', minStockMilli: 0, expiry: null, quick: false, icon: null, color: null, image: null, active: true }, [{ code: '4006381333931', packSize: 1, packPrice: null }], 24_000, actor);
    const shift = await openShift(50_000, actor, schedule);
    await completeSale({ lines: [line(cola, 2)], discount: 0, cashReceived: 2_000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });

    // Full copy in the middle of the day.
    const base = await buildBackup();
    expect(base.outboxSeq).toBeGreaterThan(0);

    // Everything after the copy only travels through the outbox.
    const cashier = await createUser({ name: 'ئارام', role: 'cashier', permissions: { creditSale: true }, maxDiscountPercent: 0, color: '#000' }, '7391', actor);
    await changePin(cashier.id, '5824', actor);
    const chips = await createProduct({ name: 'Chips', categoryId: null, price: 1_500, cost: 1_000, unit: 'pc', minStockMilli: 2_000, expiry: null, quick: true, icon: null, color: null, image: null, active: true }, [], null, actor);
    await addBarcode(chips.id, { code: '5449000000996', packSize: 1, packPrice: null }, actor);
    const cat = await createCategory({ name: 'تاقی', icon: 'package', color: '#000' }, actor);
    await deleteCategory(cat.id, actor);
    const c = await createCustomer({ name: 'هاوڕێ', phone: '0750', note: '', limit: 100_000 }, actor);
    await addOpeningDebt(c.id, 10_000, 'دەفتەر', actor, schedule);
    const credit = await completeSale({ lines: [line(cola, 4), line(chips, 1)], discount: 500, cashReceived: 0, creditPart: 4_000, customerId: c.id, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    await createReturn({ saleId: credit.id, lines: [{ key: credit.lines[0].key, qtyMilli: 1_000, restock: true }], reason: 'x', actor, shiftId: shift.id, approvals: [], schedule });
    await recordPayment(c.id, 3_000, actor, shift.id, '', schedule);
    await writeOffDebt(c.id, 500, 'بەخشین', actor, schedule);
    await setCustomerFrozen(c.id, true, actor);
    await receiveStock([{ productId: chips.id, name: chips.name, qtyMilli: 12_000, unitCost: 900, expiry: '2027-01-01' }], 'فرۆشیار', '', actor, schedule);
    await recordDamage(cola.id, 1_000, 'شکا', actor);
    const count = await startCount(actor);
    const freshCola = (await db.products.get(cola.id))!;
    await setCountLine(count.id, freshCola, 15_000);
    await applyCount(count.id, actor);
    await holdCart([line(cola, 1)], actor);
    const held = (await db.held.toArray())[0];
    await dropHeld(held.id);
    await holdCart([line(chips, 2)], actor);
    await logRemovedLine(actor, shift.id, line(cola, 1), null);
    await setMeta('settings', { ...DEFAULT_SETTINGS, market: { ...DEFAULT_SETTINGS.market, name: 'MR Market 2' } });
    await closeShift(shift.id, 52_000, null, 'تاقی', actor);

    const source = await dump();
    const entries = (await db.outbox.toArray()).filter((e) => (e.seq ?? 0) > base.outboxSeq) as OutboxEntry[];
    expect(entries.length).toBeGreaterThan(20);
    // The outbox survives a JSON round trip (that is how batches travel).
    const travelled = JSON.parse(JSON.stringify(entries)) as OutboxEntry[];

    // A new laptop: restore the full copy, then replay.
    resetDatabaseForTests(`sync-restore-${n}-${Date.now()}`);
    tracking.active = false;
    await restoreEnvelope(await parseBackup(base.bytes));
    await applyOutboxEntries(travelled);
    await repairCounters();

    const restored = await dump();
    for (const t of DATA_TABLES) expect(restored[t], t).toEqual(source[t]);
    // Numbering continues after the highest sale and shift.
    expect((await db.meta.get('counter:sale'))?.value).toBe(2);
    expect((await db.meta.get('counter:shift'))?.value).toBe(1);
  });

  it('records nothing while sync is off', async () => {
    tracking.active = false;
    await setupSystem({ managerName: 'هیوا', pin: '4826', market: DEFAULT_SETTINGS.market, schedule });
    expect(await db.outbox.count()).toBe(0);
  });
});

import { buildDay, buildSnapshot, buildTrend } from '../../src/services/cloudSummary';
import { businessDateOf } from '../../src/core/businessDay';

describe('phone summaries', () => {
  it('summarise a day, the current state and the trend', async () => {
    const { manager } = await setupSystem({ managerName: 'هیوا', pin: '4826', market: DEFAULT_SETTINGS.market, schedule });
    const actor = { id: manager.id, name: manager.name };
    const cola = await createProduct({ name: 'Cola', categoryId: null, price: 750, cost: 500, unit: 'pc', minStockMilli: 5_000, expiry: null, quick: false, icon: null, color: null, image: null, active: true }, [], 6_000, actor);
    const shift = await openShift(10_000, actor, schedule);
    await completeSale({ lines: [line(cola, 2)], discount: 0, cashReceived: 2_000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    const c = await createCustomer({ name: 'هاوڕێ', phone: '0750', note: '', limit: 100_000 }, actor);
    await completeSale({ lines: [line(cola, 1)], discount: 0, cashReceived: 0, creditPart: 750, customerId: c.id, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    const today = businessDateOf(Date.now(), schedule);

    const day = await buildDay(today, { ...DEFAULT_SETTINGS, schedule }, () => 'پۆل');
    expect(day.count).toBe(2);
    expect(day.net).toBe(2_250);
    expect(day.cash).toBe(1_500);
    expect(day.credit).toBe(750);
    expect(day.profit).toBe(750);
    expect(day.top[0]).toMatchObject({ name: 'Cola', qty: 3, revenue: 2_250 });
    expect(day.shifts[0]).toMatchObject({ status: 'open', expected: 11_500 });
    expect(day.hourly.reduce((a, b) => a + b, 0)).toBe(2_250);

    const snap = await buildSnapshot(today, { ...DEFAULT_SETTINGS, schedule }, { state: 'ok', lastAt: null, message: '' });
    expect(snap.debt).toMatchObject({ total: 750, debtors: 1 });
    expect(snap.stock.low).toBe(1);
    expect(snap.openShift).toMatchObject({ sales: 2_250, expectedCash: 11_500 });

    const trend = await buildTrend(today);
    expect(trend.days.at(-1)).toMatchObject({ d: today, net: 2_250, count: 2 });
    // Everything is plain JSON (what Firestore stores).
    expect(JSON.parse(JSON.stringify({ day, snap, trend }))).toEqual({ day, snap, trend });
  });
});
