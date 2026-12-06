import { formatIQD as iqd } from '../core/money';
import { businessDateOf, type WorkSchedule } from '../core/businessDay';
import { db, newId, nextNumber } from './db';
import { assertInt, audit, fail, put, type Actor } from './common';
import type { Approval, CartLine, Customer, DebtTx, ReturnDoc, ReturnLine, Sale, SaleLine, StockMove } from './types';

export interface CompleteSaleInput {
  lines: CartLine[];
  discount: number;
  cashReceived: number;
  creditPart: number;
  customerId: string | null;
  /** Manager approved going over the customer's limit (or a frozen account) for this sale. */
  overLimitApproved: boolean;
  approvals: Approval[];
  actor: Actor;
  shiftId: string;
  schedule: WorkSchedule;
  allowNegativeStock: boolean;
  now?: number;
}

export function cartSubtotal(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + l.total, 0);
}

/** Base stock quantity (thousandths of a piece, or grams) that a line takes from stock. */
export function stockMilliOf(line: { qtyMilli: number; packSize: number }): number {
  return line.qtyMilli * line.packSize;
}

export async function completeSale(input: CompleteSaleInput): Promise<Sale> {
  const now = input.now ?? Date.now();
  if (input.lines.length === 0) fail('empty', 'سەبەتەکە بەتاڵە');
  for (const l of input.lines) {
    assertInt(l.total, 'کۆی دێڕ');
    assertInt(l.unitPrice, 'نرخ');
    if (!Number.isSafeInteger(l.qtyMilli) || l.qtyMilli <= 0) fail('qty', `بڕی «${l.name}» هەڵەیە`);
    if (!Number.isSafeInteger(l.packSize) || l.packSize < 1) fail('pack', 'ژمارەی دانەی پاکەت هەڵەیە');
  }
  const subtotal = cartSubtotal(input.lines);
  assertInt(input.discount, 'داشکاندن');
  if (input.discount > subtotal) fail('discount', 'داشکاندن لە کۆی گشتی زیاترە');
  const total = subtotal - input.discount;
  assertInt(input.creditPart, 'بڕی قەرز');
  if (input.creditPart > total) fail('credit', 'بڕی قەرز لە کۆی گشتی زیاترە');
  if (input.creditPart > 0 && !input.customerId) fail('customer', 'کڕیاری قەرز هەڵنەبژێردراوە');
  const cashPart = total - input.creditPart;
  assertInt(input.cashReceived, 'پارەی وەرگیراو');
  if (input.cashReceived < cashPart) fail('cash', 'پارەی وەرگیراو کەمترە لە کۆی گشتی');
  const businessDate = businessDateOf(now, input.schedule);

  let sale!: Sale;
  await db.transaction(
    'rw',
    [db.meta, db.sales, db.products, db.stockMoves, db.customers, db.debtTx, db.shifts, db.audit, db.outbox],
    async () => {
      const shift = await db.shifts.get(input.shiftId);
      if (!shift || shift.status !== 'open') fail('shift', 'هیچ شەفتێک کراوە نییە');

      let customer: Customer | undefined;
      if (input.customerId) {
        customer = await db.customers.get(input.customerId);
        if (!customer || !customer.active) fail('customer', 'کڕیار نەدۆزرایەوە');
        if (input.creditPart > 0 && !input.overLimitApproved) {
          if (customer.frozen) fail('frozen', `هەژماری «${customer.name}» ڕاگیراوە`);
          if (customer.balance + input.creditPart > customer.limit) {
            fail('limit', `قەرزی «${customer.name}» لە سنوور تێدەپەڕێت`);
          }
        }
      }

      const lines: SaleLine[] = input.lines.map((l) => ({ ...l, returnedMilli: 0 }));
      sale = {
        id: newId(),
        number: await nextNumber('sale'),
        createdAt: now,
        businessDate,
        userId: input.actor.id,
        userName: input.actor.name,
        shiftId: input.shiftId,
        lines,
        subtotal,
        discount: input.discount,
        total,
        cashPart,
        cashReceived: input.cashReceived,
        change: input.cashReceived - cashPart,
        creditPart: input.creditPart,
        customerId: customer?.id ?? null,
        customerName: customer?.name ?? null,
        approvals: input.approvals,
        returnedTotal: 0,
        status: 'done',
      };
      await put(db.sales, sale);

      // Stock: one movement per line, product cache updated in the same transaction.
      for (const line of lines) {
        if (!line.productId) continue;
        const product = await db.products.get(line.productId);
        if (!product) fail('missing', `کاڵای «${line.name}» نەدۆزرایەوە`);
        const take = stockMilliOf(line);
        if (!input.allowNegativeStock && product.stockMilli < take) {
          fail('stock', `کۆگای «${product.name}» بەس نییە`);
        }
        await put(db.products, { ...product, stockMilli: product.stockMilli - take, updatedAt: now });
        const move: StockMove = {
          id: newId(),
          productId: product.id,
          deltaMilli: -take,
          type: 'sale',
          refId: sale.id,
          at: now,
          userId: input.actor.id,
          unitCost: product.cost || null,
        };
        await put(db.stockMoves, move);
      }

      if (customer && input.creditPart > 0) {
        const tx: DebtTx = {
          id: newId(),
          customerId: customer.id,
          type: 'sale',
          amount: input.creditPart,
          at: now,
          businessDate,
          userId: input.actor.id,
          userName: input.actor.name,
          shiftId: input.shiftId,
          refId: sale.id,
          note: `فرۆشتنی ژمارە ${sale.number}`,
        };
        await put(db.debtTx, tx);
        await put(db.customers, { ...customer, balance: customer.balance + input.creditPart, updatedAt: now });
      }

      if (input.discount > 0) {
        await audit(input.actor, 'discount', `داشکاندنی ${iqd(input.discount)} لە فرۆشتنی ${sale.number}`, {
          saleId: sale.id,
          amount: input.discount,
          shiftId: input.shiftId,
        });
      }
      for (const l of lines) {
        if (l.originalPrice !== null && l.originalPrice !== l.unitPrice) {
          await audit(input.actor, 'price_override', `نرخی «${l.name}» لە فرۆشتنی ${sale.number} گۆڕدرا`, {
            saleId: sale.id,
            before: l.originalPrice,
            after: l.unitPrice,
            shiftId: input.shiftId,
          });
        }
        if (!l.productId) {
          await audit(input.actor, 'open_price', `کاڵای گشتی «${l.name}» بە ${iqd(l.total)}`, { saleId: sale.id, amount: l.total, shiftId: input.shiftId });
        }
      }
      for (const a of input.approvals) {
        await audit({ id: a.byId, name: a.byName }, 'approval', `ڕێگەپێدانی «${a.action}» بۆ ${input.actor.name}`, {
          saleId: sale.id,
          action: a.action,
          cashierId: input.actor.id,
          shiftId: input.shiftId,
        });
      }
    },
  );
  return sale;
}

export interface ReturnRequestLine {
  key: string;
  qtyMilli: number;
  restock: boolean;
}

export interface CreateReturnInput {
  saleId: string;
  lines: ReturnRequestLine[];
  reason: string;
  actor: Actor;
  shiftId: string;
  approvals: Approval[];
  schedule: WorkSchedule;
  now?: number;
}

/** Amount refunded for part of a line, with the sale's discount shared out proportionally. */
export function refundAmount(sale: Pick<Sale, 'subtotal' | 'discount'>, line: Pick<SaleLine, 'total' | 'qtyMilli'>, qtyMilli: number): number {
  const lineShare = (line.total * qtyMilli) / line.qtyMilli;
  const afterDiscount = sale.subtotal > 0 ? lineShare * (1 - sale.discount / sale.subtotal) : lineShare;
  return Math.round(afterDiscount);
}

export async function createReturn(input: CreateReturnInput): Promise<ReturnDoc> {
  const now = input.now ?? Date.now();
  const businessDate = businessDateOf(now, input.schedule);
  let doc!: ReturnDoc;

  await db.transaction(
    'rw',
    [db.meta, db.sales, db.returns, db.products, db.stockMoves, db.customers, db.debtTx, db.shifts, db.audit, db.outbox],
    async () => {
      const shift = await db.shifts.get(input.shiftId);
      if (!shift || shift.status !== 'open') fail('shift', 'هیچ شەفتێک کراوە نییە');
      const sale = await db.sales.get(input.saleId);
      if (!sale) fail('missing', 'فرۆشتن نەدۆزرایەوە');

      const lines = sale.lines.map((l) => ({ ...l }));
      const returnLines: ReturnLine[] = [];
      for (const req of input.lines) {
        if (req.qtyMilli <= 0) continue;
        const line = lines.find((l) => l.key === req.key);
        if (!line) fail('missing', 'دێڕی فرۆشتن نەدۆزرایەوە');
        if (!Number.isSafeInteger(req.qtyMilli) || req.qtyMilli > line.qtyMilli - line.returnedMilli) {
          fail('qty', `بڕی گەڕاوەی «${line.name}» لە بڕی فرۆشراو زیاترە`);
        }
        returnLines.push({
          key: line.key,
          productId: line.productId,
          name: line.name,
          unit: line.unit,
          packSize: line.packSize,
          qtyMilli: req.qtyMilli,
          amount: refundAmount(sale, line, req.qtyMilli),
          restock: req.restock && line.productId !== null,
        });
        line.returnedMilli += req.qtyMilli;
      }
      if (returnLines.length === 0) fail('empty', 'هیچ کاڵایەک بۆ گەڕاندنەوە هەڵنەبژێردراوە');

      let total = returnLines.reduce((s, l) => s + l.amount, 0);
      const fullyReturned = lines.every((l) => l.returnedMilli === l.qtyMilli);
      if (fullyReturned) {
        // Rounding must never leave a dinar behind or refund one too many.
        const exact = sale.total - sale.returnedTotal;
        returnLines[returnLines.length - 1].amount += exact - total;
        total = exact;
      }
      const cap = sale.total - sale.returnedTotal;
      if (total > cap) {
        returnLines[returnLines.length - 1].amount -= total - cap;
        total = cap;
      }
      if (returnLines.some((l) => l.amount < 0)) fail('amount', 'بڕی گەڕاندنەوە هەڵەیە');

      // Credit sales: the refund first reduces what the customer still owes for this sale.
      let debtReduce = 0;
      let customer: Customer | undefined;
      if (sale.customerId && sale.creditPart > 0) {
        customer = await db.customers.get(sale.customerId);
        const earlier = await db.returns.where('saleId').equals(sale.id).toArray();
        const creditLeft = sale.creditPart - earlier.reduce((s, r) => s + r.debtReduce, 0);
        debtReduce = Math.max(0, Math.min(total, creditLeft, customer?.balance ?? 0));
      }
      const cashRefund = total - debtReduce;

      doc = {
        id: newId(),
        number: await nextNumber('return'),
        saleId: sale.id,
        saleNumber: sale.number,
        createdAt: now,
        businessDate,
        userId: input.actor.id,
        userName: input.actor.name,
        shiftId: input.shiftId,
        lines: returnLines,
        total,
        cashRefund,
        debtReduce,
        customerId: sale.customerId,
        reason: input.reason.trim(),
        approvals: input.approvals,
      };
      await put(db.returns, doc);

      const returnedTotal = sale.returnedTotal + total;
      const updatedSale: Sale = { ...sale, lines, returnedTotal, status: fullyReturned ? 'returned' : 'partial-return' };
      await put(db.sales, updatedSale);

      for (const rl of returnLines) {
        if (!rl.restock || !rl.productId) continue;
        const product = await db.products.get(rl.productId);
        if (!product) continue;
        const add = rl.qtyMilli * rl.packSize;
        await put(db.products, { ...product, stockMilli: product.stockMilli + add, updatedAt: now });
        await put(db.stockMoves, {
          id: newId(),
          productId: product.id,
          deltaMilli: add,
          type: 'return',
          refId: doc.id,
          at: now,
          userId: input.actor.id,
          unitCost: product.cost || null,
        });
      }

      if (customer && debtReduce > 0) {
        await put(db.debtTx, {
          id: newId(),
          customerId: customer.id,
          type: 'return',
          amount: -debtReduce,
          at: now,
          businessDate,
          userId: input.actor.id,
          userName: input.actor.name,
          shiftId: input.shiftId,
          refId: doc.id,
          note: `گەڕاندنەوەی فرۆشتنی ${sale.number}`,
        });
        await put(db.customers, { ...customer, balance: customer.balance - debtReduce, updatedAt: now });
      }

      await audit(input.actor, 'return', `گەڕاندنەوەی ${iqd(total)} لە فرۆشتنی ${sale.number}`, {
        returnId: doc.id,
        saleId: sale.id,
        total,
        cashRefund,
        debtReduce,
        reason: doc.reason,
        shiftId: input.shiftId,
        approvals: input.approvals,
      });
    },
  );
  return doc;
}

/** Records that a scanned line was removed from the cart (anti-theft log). */
export async function logRemovedLine(actor: Actor, shiftId: string | null, line: CartLine, approvedBy: Approval | null): Promise<void> {
  await db.transaction('rw', [db.audit, db.outbox], () =>
    audit(actor, 'line_removed', `«${line.name}» لە سەبەتە لابرا (${iqd(line.total)})`, {
      shiftId,
      productId: line.productId,
      amount: line.total,
      approvedBy: approvedBy?.byName ?? null,
    }),
  );
}

export async function logClearedCart(actor: Actor, shiftId: string | null, lines: CartLine[], approvedBy: Approval | null): Promise<void> {
  await db.transaction('rw', [db.audit, db.outbox], () =>
    audit(actor, 'cart_cleared', `سەبەتەیەکی ${lines.length} دێڕی هەڵوەشێنرایەوە (${iqd(cartSubtotal(lines))})`, {
      shiftId,
      amount: cartSubtotal(lines),
      lines: lines.map((l) => ({ name: l.name, total: l.total })),
      approvedBy: approvedBy?.byName ?? null,
    }),
  );
}
