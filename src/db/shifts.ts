import { formatIQD as iqd } from '../core/money';
import { businessDateOf, type WorkSchedule } from '../core/businessDay';
import { db, newId, nextNumber } from './db';
import { assertInt, audit, fail, put, type Actor } from './common';
import type { Shift, ShiftTotals } from './types';

export async function getOpenShift(): Promise<Shift | undefined> {
  return db.shifts.where('status').equals('open').first();
}

export async function openShift(openingCash: number, actor: Actor, schedule: WorkSchedule, now = Date.now()): Promise<Shift> {
  assertInt(openingCash, 'پارەی سەرەتا');
  let shift!: Shift;
  await db.transaction('rw', [db.meta, db.shifts, db.audit, db.outbox], async () => {
    if (await db.shifts.where('status').equals('open').first()) fail('open', 'شەفتێک پێشتر کراوەتەوە');
    shift = {
      id: newId(),
      number: await nextNumber('shift'),
      status: 'open',
      businessDate: businessDateOf(now, schedule),
      openedAt: now,
      openedBy: actor.id,
      openedByName: actor.name,
      openingCash,
      closedAt: null,
      closedBy: null,
      closedByName: null,
      countedCash: null,
      expectedCash: null,
      difference: null,
      denominations: null,
      note: '',
      totals: null,
    };
    await put(db.shifts, shift);
    await audit(actor, 'shift_open', `شەفتی ${shift.number} کرایەوە بە ${iqd(openingCash)}`, { shiftId: shift.id, openingCash });
  });
  return shift;
}

export async function computeShiftTotals(shiftId: string): Promise<ShiftTotals> {
  const sales = await db.sales.where('shiftId').equals(shiftId).toArray();
  const returns = await db.returns.where('shiftId').equals(shiftId).toArray();
  const payments = (await db.debtTx.where('shiftId').equals(shiftId).toArray()).filter((t) => t.type === 'payment');
  const removed = (await db.audit.where('action').anyOf('line_removed', 'cart_cleared').toArray()).filter(
    (a) => (a.data as { shiftId?: string } | undefined)?.shiftId === shiftId,
  );
  const byUser = new Map<string, { userId: string; userName: string; count: number; total: number }>();
  for (const s of sales) {
    const u = byUser.get(s.userId) ?? { userId: s.userId, userName: s.userName, count: 0, total: 0 };
    u.count += 1;
    u.total += s.total;
    byUser.set(s.userId, u);
  }
  return {
    salesCount: sales.length,
    salesTotal: sales.reduce((n, s) => n + s.total, 0),
    cashSales: sales.reduce((n, s) => n + s.cashPart, 0),
    creditSales: sales.reduce((n, s) => n + s.creditPart, 0),
    debtPayments: payments.reduce((n, t) => n - t.amount, 0),
    cashRefunds: returns.reduce((n, r) => n + r.cashRefund, 0),
    debtRefunds: returns.reduce((n, r) => n + r.debtReduce, 0),
    discounts: sales.reduce((n, s) => n + s.discount, 0),
    removedLines: removed.length,
    byUser: [...byUser.values()].sort((a, b) => b.total - a.total),
  };
}

export function expectedCashOf(openingCash: number, t: ShiftTotals): number {
  return openingCash + t.cashSales + t.debtPayments - t.cashRefunds;
}

export async function closeShift(
  shiftId: string,
  countedCash: number,
  denominations: Record<string, number> | null,
  note: string,
  actor: Actor,
  now = Date.now(),
): Promise<Shift> {
  assertInt(countedCash, 'پارەی ژمێردراو');
  let closed!: Shift;
  await db.transaction('rw', [db.shifts, db.sales, db.returns, db.debtTx, db.audit, db.outbox], async () => {
    const shift = await db.shifts.get(shiftId);
    if (!shift || shift.status !== 'open') fail('shift', 'ئەم شەفتە کراوە نییە');
    const totals = await computeShiftTotals(shiftId);
    const expected = expectedCashOf(shift.openingCash, totals);
    const difference = countedCash - expected;
    if (difference !== 0 && !note.trim()) fail('note', 'جیاوازیی پارە هەیە، تکایە هۆکارەکەی بنووسە');
    closed = {
      ...shift,
      status: 'closed',
      closedAt: now,
      closedBy: actor.id,
      closedByName: actor.name,
      countedCash,
      expectedCash: expected,
      difference,
      denominations,
      note: note.trim(),
      totals,
    };
    await put(db.shifts, closed);
    await audit(actor, 'shift_close', `شەفتی ${shift.number} داخرا، ${difference === 0 ? 'پارەکە ڕێک بوو' : `${difference < 0 ? 'کەمی' : 'زیادەی'} ${iqd(Math.abs(difference))}`}`, {
      shiftId,
      expected,
      countedCash,
      difference,
    });
  });
  return closed;
}
