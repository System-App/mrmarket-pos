import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SCHEDULE } from '../../src/core/businessDay';
import { resetDatabaseForTests, db, DEFAULT_SETTINGS } from '../../src/db/db';
import { setupSystem, createUser, verifyUserPin, resetPinWithRecovery, isInitialized } from '../../src/db/users';
import { createProduct, findByBarcode, addBarcode, nextInternalBarcode, unitPriceFor, updateProduct } from '../../src/db/products';
import { completeSale, createReturn, refundAmount } from '../../src/db/sales';
import { openShift, closeShift, computeShiftTotals } from '../../src/db/shifts';
import { createCustomer, recordPayment, writeOffDebt, agingOf, customerStatement } from '../../src/db/customers';
import { receiveStock, startCount, setCountLine, applyCount, averageCost, setStock } from '../../src/db/stock';
import { buildBackup, parseBackup, restoreEnvelope, BackupError } from '../../src/db/backup';
import { verifyIntegrity } from '../../src/db/integrity';
import { addNewCategories, createCategory, deleteCategory, OFFERED_KEY } from '../../src/db/categories';
import type { CartLine, User } from '../../src/db/types';
import type { Actor } from '../../src/db/common';

let n = 0;
let manager: User;
let actor: Actor;
const schedule = DEFAULT_SCHEDULE;

beforeEach(async () => {
  resetDatabaseForTests(`test-${++n}-${Date.now()}`);
  const r = await setupSystem({ managerName: 'هیوا', pin: '4826', market: DEFAULT_SETTINGS.market, schedule });
  manager = r.manager;
  actor = { id: manager.id, name: manager.name };
});

async function product(name: string, price: number, code: string, stock = 10, cost = 0) {
  return createProduct(
    { name, categoryId: null, price, cost, unit: 'pc', minStockMilli: 0, expiry: null, quick: false, icon: null, color: null, image: null, active: true },
    [{ code, packSize: 1, packPrice: null }],
    stock * 1000,
    actor,
  );
}

function line(p: { id: string; name: string; price: number; cost: number }, qty: number, packSize = 1, unitPrice = p.price): CartLine {
  return {
    key: crypto.randomUUID(),
    productId: p.id,
    name: p.name,
    barcode: null,
    unit: 'pc',
    packSize,
    qtyMilli: qty * 1000,
    unitPrice,
    total: unitPrice * qty,
    unitCost: p.cost * packSize,
    originalPrice: null,
    note: null,
  };
}

describe('setup and users', () => {
  it('initializes once and verifies PINs with lockout', async () => {
    expect(await isInitialized()).toBe(true);
    await expect(setupSystem({ managerName: 'x', pin: '4826', market: DEFAULT_SETTINGS.market, schedule })).rejects.toThrow();
    const cashier = await createUser({ name: 'ئارام', role: 'cashier', permissions: {}, maxDiscountPercent: 0, color: '#000' }, '7391', actor);
    expect(await verifyUserPin(cashier, '7391')).toBe(true);
    for (let i = 0; i < 5; i++) expect(await verifyUserPin(cashier, '0000')).toBe(false);
    expect(await verifyUserPin(cashier, '7391')).toBe(false); // locked for a minute
  });
  it('refuses weak PINs', async () => {
    await expect(createUser({ name: 'a', role: 'cashier', permissions: {}, maxDiscountPercent: 0, color: '#000' }, '1234', actor)).rejects.toThrow();
  });
  it('resets a manager PIN only with the right recovery key', async () => {
    resetDatabaseForTests(`rk-${Date.now()}`);
    const r = await setupSystem({ managerName: 'هیوا', pin: '4826', market: DEFAULT_SETTINGS.market, schedule });
    expect(await resetPinWithRecovery('AAAA-BBBB-CCCC-DDDD', r.manager.id, '5917')).toBe(false);
    expect(await resetPinWithRecovery(r.recoveryKey.toLowerCase(), r.manager.id, '5917')).toBe(true);
    const fresh = (await db.users.get(r.manager.id))!;
    expect(await verifyUserPin(fresh, '5917')).toBe(true);
  });
});

describe('products', () => {
  it('rejects duplicate barcodes, accepts an odd check digit, finds UPC as EAN', async () => {
    await product('چا', 3000, '4006381333931');
    await expect(product('قاوە', 5000, '4006381333931')).rejects.toThrow(/پێشتر/);
    // Printed with a check digit that does not fit: still the product's code.
    const odd = await product('قاوە', 5000, '4006381333932');
    expect((await findByBarcode('4006381333932'))?.product.id).toBe(odd.id);
    // Registered as UPC-A, scanned as EAN-13 (and the other way round).
    const upc = await product('ئاوی بچووک', 250, '036000291452');
    expect((await findByBarcode('0036000291452'))?.product.id).toBe(upc.id);
  });
  it('supports pack barcodes and internal barcodes', async () => {
    const water = await product('ئاو', 250, '96385074', 120);
    const carton = await addBarcode(water.id, { code: '036000291452', packSize: 12, packPrice: 2500 }, actor);
    const found = await findByBarcode('036000291452');
    expect(found?.product.id).toBe(water.id);
    expect(unitPriceFor(water, carton)).toBe(2500);
    const a = await nextInternalBarcode();
    const b = await nextInternalBarcode();
    expect(a).not.toBe(b);
    expect(a.startsWith('20')).toBe(true);
  });
  it('logs price changes', async () => {
    const p = await product('چا', 3000, '4006381333931');
    await updateProduct(p.id, { ...p, price: 3250 }, actor);
    const log = await db.audit.where('action').equals('price_change').toArray();
    expect(log).toHaveLength(1);
  });
});

describe('sales', () => {
  it('completes a cash sale, numbers it and takes stock', async () => {
    const p = await product('چیپس', 1000, '4006381333931', 10, 700);
    const shift = await openShift(50000, actor, schedule);
    const sale = await completeSale({
      lines: [line(p, 3)],
      discount: 0,
      cashReceived: 5000,
      creditPart: 0,
      customerId: null,
      overLimitApproved: false,
      approvals: [],
      actor,
      shiftId: shift.id,
      schedule,
      allowNegativeStock: true,
    });
    expect(sale.number).toBe(1);
    expect(sale.total).toBe(3000);
    expect(sale.change).toBe(2000);
    expect((await db.products.get(p.id))!.stockMilli).toBe(7000);
    const second = await completeSale({ lines: [line(p, 1)], discount: 0, cashReceived: 1000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    expect(second.number).toBe(2);
  });
  it('takes pack quantity from stock', async () => {
    const water = await product('ئاو', 250, '96385074', 120);
    const shift = await openShift(0, actor, schedule);
    await completeSale({ lines: [{ ...line(water, 2, 12, 2500) }], discount: 0, cashReceived: 5000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    expect((await db.products.get(water.id))!.stockMilli).toBe(96000);
  });
  it('refuses a sale without an open shift and rolls back completely', async () => {
    const p = await product('چا', 3000, '4006381333931');
    await expect(
      completeSale({ lines: [line(p, 1)], discount: 0, cashReceived: 3000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: 'none', schedule, allowNegativeStock: true }),
    ).rejects.toThrow(/شەفت/);
    expect(await db.sales.count()).toBe(0);
    expect((await db.products.get(p.id))!.stockMilli).toBe(10000);
    expect(await db.meta.get('counter:sale')).toBeUndefined();
  });
  it('refuses cash below the total', async () => {
    const p = await product('چا', 3000, '4006381333931');
    const shift = await openShift(0, actor, schedule);
    await expect(
      completeSale({ lines: [line(p, 1)], discount: 0, cashReceived: 2000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true }),
    ).rejects.toThrow();
  });
});

describe('debt', () => {
  it('enforces the limit, allows manager override, and splits payment', async () => {
    const p = await product('برنج', 35000, '4006381333931');
    const c = await createCustomer({ name: 'کاکە ڕەشید', phone: '٠٧٥٠١٢٣٤٥٦٧', note: '', limit: 50000 }, actor);
    expect(c.phone).toBe('07501234567');
    const shift = await openShift(0, actor, schedule);
    const base = { discount: 0, customerId: c.id, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true };
    await completeSale({ ...base, lines: [line(p, 1)], cashReceived: 0, creditPart: 35000, overLimitApproved: false });
    // 15,000 left on the limit: a second 35,000 purchase must not go fully on credit...
    await expect(completeSale({ ...base, lines: [line(p, 1)], cashReceived: 0, creditPart: 35000, overLimitApproved: false })).rejects.toThrow(/سنوور/);
    // ...but can be split: 15,000 credit + 20,000 cash.
    const split = await completeSale({ ...base, lines: [line(p, 1)], cashReceived: 20000, creditPart: 15000, overLimitApproved: false });
    expect(split.cashPart).toBe(20000);
    expect((await db.customers.get(c.id))!.balance).toBe(50000);
    // At the limit, only a manager approval lets more go on credit.
    const over = await completeSale({ ...base, lines: [line(p, 1)], cashReceived: 0, creditPart: 35000, overLimitApproved: true, approvals: [{ action: 'over_limit', byId: manager.id, byName: manager.name, at: Date.now() }] });
    expect(over.creditPart).toBe(35000);
    expect((await db.customers.get(c.id))!.balance).toBe(85000);

    await recordPayment(c.id, 85000, actor, shift.id, '', schedule);
    expect((await db.customers.get(c.id))!.balance).toBe(0);
    await expect(recordPayment(c.id, 1, actor, shift.id, '', schedule)).rejects.toThrow();
    const st = await customerStatement(c.id);
    expect(st[st.length - 1].running).toBe(0);
  });
  it('writes off only with a reason and never below zero', async () => {
    const c = await createCustomer({ name: 'ئازاد', phone: '', note: '', limit: 100000 }, actor);
    const p = await product('چا', 10000, '4006381333931');
    const shift = await openShift(0, actor, schedule);
    await completeSale({ lines: [line(p, 1)], discount: 0, cashReceived: 0, creditPart: 10000, customerId: c.id, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    await expect(writeOffDebt(c.id, 5000, '', actor, schedule)).rejects.toThrow();
    await expect(writeOffDebt(c.id, 20000, 'هەژار', actor, schedule)).rejects.toThrow();
    await writeOffDebt(c.id, 10000, 'هەژار', actor, schedule);
    expect((await db.customers.get(c.id))!.balance).toBe(0);
  });
  it('ages debt oldest-first', () => {
    const txs = [
      { amount: 20000, businessDate: '2026-10-01', at: 1 },
      { amount: 10000, businessDate: '2026-11-20', at: 2 },
      { amount: -25000, businessDate: '2026-11-25', at: 3 },
    ];
    const a = agingOf(txs, '2026-12-06');
    expect(a.balance).toBe(5000);
    expect(a.oldestUnpaidDate).toBe('2026-11-20');
    expect(a.bucket).toBe('fresh');
    expect(agingOf([{ amount: 5000, businessDate: '2026-09-01', at: 1 }], '2026-12-06').bucket).toBe('old');
  });
});

describe('returns', () => {
  it('shares the discount proportionally and never refunds more than paid', async () => {
    expect(refundAmount({ subtotal: 10000, discount: 1000 }, { total: 4000, qtyMilli: 2000 }, 1000)).toBe(1800);
    const a = await product('ئا', 3333, '4006381333931');
    const b = await product('بێ', 6667, '96385074');
    const shift = await openShift(0, actor, schedule);
    const sale = await completeSale({ lines: [line(a, 1), line(b, 1)], discount: 1, cashReceived: 9999, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    const r1 = await createReturn({ saleId: sale.id, lines: [{ key: sale.lines[0].key, qtyMilli: 1000, restock: true }], reason: '', actor, shiftId: shift.id, approvals: [], schedule });
    const r2 = await createReturn({ saleId: sale.id, lines: [{ key: sale.lines[1].key, qtyMilli: 1000, restock: false }], reason: '', actor, shiftId: shift.id, approvals: [], schedule });
    expect(r1.total + r2.total).toBe(sale.total);
    const after = (await db.sales.get(sale.id))!;
    expect(after.status).toBe('returned');
    expect((await db.products.get(a.id))!.stockMilli).toBe(10000);
    expect((await db.products.get(b.id))!.stockMilli).toBe(9000); // damaged, not restocked
    await expect(createReturn({ saleId: sale.id, lines: [{ key: sale.lines[0].key, qtyMilli: 1000, restock: true }], reason: '', actor, shiftId: shift.id, approvals: [], schedule })).rejects.toThrow();
  });
  it('reduces debt first for credit sales', async () => {
    const c = await createCustomer({ name: 'سۆران', phone: '', note: '', limit: 100000 }, actor);
    const p = await product('چا', 10000, '4006381333931');
    const shift = await openShift(0, actor, schedule);
    const sale = await completeSale({ lines: [line(p, 2)], discount: 0, cashReceived: 5000, creditPart: 15000, customerId: c.id, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    const r = await createReturn({ saleId: sale.id, lines: [{ key: sale.lines[0].key, qtyMilli: 2000, restock: true }], reason: '', actor, shiftId: shift.id, approvals: [], schedule });
    expect(r.debtReduce).toBe(15000);
    expect(r.cashRefund).toBe(5000);
    expect((await db.customers.get(c.id))!.balance).toBe(0);
  });
});

describe('shifts', () => {
  it('computes expected cash and requires a note for differences', async () => {
    const p = await product('چا', 3000, '4006381333931');
    const c = await createCustomer({ name: 'دلێر', phone: '', note: '', limit: 100000 }, actor);
    const shift = await openShift(20000, actor, schedule);
    const base = { discount: 0, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true };
    const s1 = await completeSale({ ...base, lines: [line(p, 2)], cashReceived: 10000, creditPart: 0, customerId: null });
    await completeSale({ ...base, lines: [line(p, 1)], cashReceived: 0, creditPart: 3000, customerId: c.id });
    await recordPayment(c.id, 2000, actor, shift.id, '', schedule);
    await createReturn({ saleId: s1.id, lines: [{ key: s1.lines[0].key, qtyMilli: 1000, restock: true }], reason: '', actor, shiftId: shift.id, approvals: [], schedule });
    const t = await computeShiftTotals(shift.id);
    expect(t.cashSales).toBe(6000);
    expect(t.creditSales).toBe(3000);
    expect(t.debtPayments).toBe(2000);
    expect(t.cashRefunds).toBe(3000);
    // 20,000 + 6,000 + 2,000 - 3,000 = 25,000
    await expect(closeShift(shift.id, 24000, null, '', actor)).rejects.toThrow(/هۆکار/);
    const closed = await closeShift(shift.id, 25000, null, '', actor);
    expect(closed.expectedCash).toBe(25000);
    expect(closed.difference).toBe(0);
  });
  it('allows only one open shift', async () => {
    await openShift(0, actor, schedule);
    await expect(openShift(0, actor, schedule)).rejects.toThrow();
  });
});

describe('stock', () => {
  it('averages cost and applies counts as differences', async () => {
    expect(averageCost(10000, 700, 10000, 900)).toBe(800);
    const p = await product('شیر', 1500, '4006381333931', 10, 1000);
    await receiveStock([{ productId: p.id, name: p.name, qtyMilli: 10000, unitCost: 1200, expiry: '2027-01-10' }], 'جوملە', '', actor, schedule);
    const after = (await db.products.get(p.id))!;
    expect(after.stockMilli).toBe(20000);
    expect(after.cost).toBe(1100);
    const count = await startCount(actor);
    await setCountLine(count.id, after, 18000);
    // A sale happens after counting: it must not be undone by the count.
    const shift = await openShift(0, actor, schedule);
    await completeSale({ lines: [line(after, 1)], discount: 0, cashReceived: 1500, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    await applyCount(count.id, actor);
    expect((await db.products.get(p.id))!.stockMilli).toBe(17000);
  });
});

describe('backup and integrity', () => {
  it('round-trips a backup and detects tampering', async () => {
    const p = await product('چا', 3000, '4006381333931');
    const shift = await openShift(0, actor, schedule);
    await completeSale({ lines: [line(p, 1)], discount: 0, cashReceived: 3000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    const { bytes } = await buildBackup();
    const env = await parseBackup(bytes);
    expect(env.counts.sales).toBe(1);

    resetDatabaseForTests(`restore-${Date.now()}`);
    await restoreEnvelope(env);
    expect(await db.sales.count()).toBe(1);
    expect((await db.products.get(p.id))!.stockMilli).toBe(9000);
    expect(await isInitialized()).toBe(true);

    // A sale after restore continues the numbering.
    const s2 = await completeSale({ lines: [line(p, 1)], discount: 0, cashReceived: 3000, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    expect(s2.number).toBe(2);

    const text = new TextDecoder().decode(new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
    const tampered = new TextEncoder().encode(text.replace('"total":3000', '"total":1000'));
    await expect(parseBackup(tampered)).rejects.toBeInstanceOf(BackupError);
    await expect(parseBackup(new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(BackupError);
  });
  it('repairs cached stock and debt from the ledgers', async () => {
    const p = await product('چا', 3000, '4006381333931', 10);
    await db.products.update(p.id, { stockMilli: 999 });
    const report = await verifyIntegrity();
    expect(report.productsFixed).toBe(1);
    expect((await db.products.get(p.id))!.stockMilli).toBe(10000);
  });
});

describe('setting stock from the product window', () => {
  it('counts a product learned at the till and already sold', async () => {
    // Learned at the till without a count, then 3 sold: stock went to -3.
    const p = await createProduct(
      { name: 'نانی سەمون', categoryId: null, price: 250, cost: 0, unit: 'pc', minStockMilli: 0, expiry: null, quick: true, icon: null, color: null, image: null, active: true },
      [],
      null,
      actor,
    );
    expect(p.stockTracked).toBe(false);
    const shift = await openShift(0, actor, schedule);
    await completeSale({ lines: [line(p, 3)], discount: 0, cashReceived: 750, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    expect((await db.products.get(p.id))!.stockMilli).toBe(-3000);

    // The manager counts 40 on the shelf.
    const saved = await setStock(p.id, 40000, actor);
    expect(saved.stockTracked).toBe(true);
    expect(saved.stockMilli).toBe(40000);
    const moves = await db.stockMoves.where('productId').equals(p.id).toArray();
    expect(moves.find((m) => m.type === 'adjust')?.deltaMilli).toBe(43000);
    const log = await db.audit.where('action').equals('stock_set').toArray();
    expect(log[0].summary).toContain('40');

    // Sales take from the count, and the ledger still adds up.
    await completeSale({ lines: [line(p, 2)], discount: 0, cashReceived: 500, creditPart: 0, customerId: null, overLimitApproved: false, approvals: [], actor, shiftId: shift.id, schedule, allowNegativeStock: true });
    expect((await db.products.get(p.id))!.stockMilli).toBe(38000);
    const report = await verifyIntegrity();
    expect(report.productsFixed).toBe(0);
  });

  it('refuses a broken count and records no move when nothing changes', async () => {
    const p = await product('چا', 3000, '4006381333931', 10);
    await expect(setStock(p.id, -1000, actor)).rejects.toThrow();
    await expect(setStock(p.id, 1500, actor)).rejects.toThrow(/تەواو/);
    await setStock(p.id, 10000, actor);
    const adjust = (await db.stockMoves.where('productId').equals(p.id).toArray()).filter((m) => m.type === 'adjust');
    expect(adjust).toHaveLength(0);
  });
});

describe('categories from an update', () => {
  const NEW = ['دایبی منداڵان', 'بابەتی مجەمیدە', 'بابەتی قوتوو'];
  const names = async () => (await db.categories.orderBy('order').toArray()).map((c) => c.name);

  /** A shop set up before the update: the old twelve categories, nothing offered. */
  async function oldShop() {
    for (const c of await db.categories.toArray()) {
      if (NEW.includes(c.name)) await db.categories.delete(c.id);
      if (c.name === 'هی تر') await db.categories.put({ ...c, order: 12 });
    }
    await db.meta.delete(OFFERED_KEY);
  }

  it('a new shop has them before "هی تر" and gets nothing twice', async () => {
    const list = await names();
    expect(list.slice(-4)).toEqual([...NEW, 'هی تر']);
    expect(await addNewCategories()).toEqual([]);
    expect(await names()).toEqual(list);
  });

  it('a shop in use gets them once, keeps its own order, and a deleted one stays deleted', async () => {
    await oldShop();
    const before = await db.categories.toArray();
    const p = await createProduct(
      { name: 'شیر', categoryId: before[1].id, price: 1000, cost: 0, unit: 'pc', minStockMilli: 0, expiry: null, quick: false, icon: null, color: null, image: null, active: true },
      [{ code: '5901234123457', packSize: 1, packPrice: null }],
      0,
      actor,
    );
    expect(await addNewCategories()).toEqual(NEW);
    const list = await names();
    expect(list).toHaveLength(15);
    expect(list.slice(-4)).toEqual([...NEW, 'هی تر']);
    expect(list.slice(0, 11)).toEqual(before.filter((c) => c.name !== 'هی تر').sort((a, b) => a.order - b.order).map((c) => c.name));
    expect(new Set((await db.categories.toArray()).map((c) => c.order)).size).toBe(15);
    expect((await db.products.get(p.id))?.categoryId).toBe(before[1].id);
    expect((await db.audit.toArray()).filter((a) => a.action === 'category_change')).toHaveLength(3);

    expect(await addNewCategories()).toEqual([]);
    const frozen = (await db.categories.toArray()).find((c) => c.name === 'بابەتی مجەمیدە')!;
    await deleteCategory(frozen.id, actor);
    expect(await addNewCategories()).toEqual([]);
    expect(await names()).not.toContain('بابەتی مجەمیدە');
  });

  it('skips one the manager already made under another name, and leaves a moved "هی تر" alone', async () => {
    await oldShop();
    const other = (await db.categories.toArray()).find((c) => c.name === 'هی تر')!;
    await db.categories.put({ ...other, order: 0 });
    await createCategory({ name: 'مجەمیدە', icon: 'snowflake', color: '#000' }, actor);
    expect(await addNewCategories()).toEqual(['دایبی منداڵان', 'بابەتی قوتوو']);
    const list = await names();
    expect(list[0]).toBe('هی تر');
    expect(list.slice(-3)).toEqual(['مجەمیدە', 'دایبی منداڵان', 'بابەتی قوتوو']);
  });
});
