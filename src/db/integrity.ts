import { db } from './db';
import { audit, put, SYSTEM_ACTOR } from './common';

export interface IntegrityReport {
  productsFixed: number;
  customersFixed: number;
  checkedProducts: number;
  checkedCustomers: number;
}

/**
 * Recomputes every product's stock and every customer's debt from their
 * ledgers and repairs the cached values if they ever drift.
 */
export async function verifyIntegrity(): Promise<IntegrityReport> {
  const stock = new Map<string, number>();
  await db.stockMoves.each((m) => stock.set(m.productId, (stock.get(m.productId) ?? 0) + m.deltaMilli));
  const debt = new Map<string, number>();
  await db.debtTx.each((t) => debt.set(t.customerId, (debt.get(t.customerId) ?? 0) + t.amount));

  const report: IntegrityReport = { productsFixed: 0, customersFixed: 0, checkedProducts: 0, checkedCustomers: 0 };
  await db.transaction('rw', [db.products, db.customers, db.audit, db.outbox], async () => {
    const products = await db.products.toArray();
    for (const p of products) {
      report.checkedProducts++;
      const expected = stock.get(p.id) ?? 0;
      if (p.stockMilli !== expected) {
        report.productsFixed++;
        await put(db.products, { ...p, stockMilli: expected });
        await audit(SYSTEM_ACTOR, 'integrity_fix', `کۆگای «${p.name}» ڕاست کرایەوە`, { productId: p.id, before: p.stockMilli, after: expected });
      }
    }
    const customers = await db.customers.toArray();
    for (const c of customers) {
      report.checkedCustomers++;
      const expected = debt.get(c.id) ?? 0;
      if (c.balance !== expected) {
        report.customersFixed++;
        await put(db.customers, { ...c, balance: expected });
        await audit(SYSTEM_ACTOR, 'integrity_fix', `قەرزی «${c.name}» ڕاست کرایەوە`, { customerId: c.id, before: c.balance, after: expected });
      }
    }
  });
  return report;
}

/**
 * Sets every number counter to at least the highest number in use, so new
 * sales, returns, shifts and internal barcodes never repeat an old number
 * (needed after restoring from the cloud, where counters are not replayed).
 */
export async function repairCounters(): Promise<void> {
  const maxOf = async (table: 'sales' | 'returns' | 'shifts' | 'receipts') => (await db.table(table).orderBy('number').last())?.number ?? 0;
  const internal = (await db.barcodes.toArray())
    .filter((b) => b.internal && /^20\d{11}$/.test(b.code))
    .reduce((m, b) => Math.max(m, Number(b.code.slice(2, 12))), 0);
  const wanted: Record<string, number> = {
    sale: await maxOf('sales'),
    return: await maxOf('returns'),
    shift: await maxOf('shifts'),
    receipt: await maxOf('receipts'),
    internalBarcode: internal,
  };
  await db.transaction('rw', [db.meta], async () => {
    for (const [name, max] of Object.entries(wanted)) {
      const key = `counter:${name}`;
      const row = await db.meta.get(key);
      if (((row?.value as number | undefined) ?? 0) < max) await db.meta.put({ key, value: max });
    }
  });
}
