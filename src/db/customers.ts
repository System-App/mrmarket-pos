import { formatIQD as iqd } from '../core/money';
import { businessDateOf, type WorkSchedule } from '../core/businessDay';
import { daysBetween } from '../core/dates';
import { cleanText, normalizeForSearch, toLatinDigits } from '../core/text';
import { db, newId } from './db';
import { assertInt, audit, fail, put, type Actor } from './common';
import type { Customer, DebtTx } from './types';

const CARD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomCardCode(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return [...a].map((b) => CARD_ALPHABET[b % CARD_ALPHABET.length]).join('');
}

export interface CustomerInput {
  name: string;
  phone: string;
  note: string;
  limit: number;
}

function cleanPhone(phone: string): string {
  return toLatinDigits(phone).replace(/[^\d+]/g, '');
}

export async function createCustomer(input: CustomerInput, actor: Actor): Promise<Customer> {
  const name = cleanText(input.name);
  if (!name) fail('name', 'ناوی کڕیار پێویستە');
  assertInt(input.limit, 'سنووری قەرز');
  const now = Date.now();
  let customer!: Customer;
  await db.transaction('rw', [db.customers, db.audit, db.outbox], async () => {
    let cardCode = randomCardCode();
    while (await db.customers.where('cardCode').equals(cardCode).first()) cardCode = randomCardCode();
    customer = {
      id: newId(),
      name,
      nameNorm: normalizeForSearch(name),
      phone: cleanPhone(input.phone),
      note: input.note.trim(),
      limit: input.limit,
      balance: 0,
      active: true,
      frozen: false,
      cardCode,
      createdAt: now,
      updatedAt: now,
    };
    await put(db.customers, customer);
    await audit(actor, 'customer_create', `کڕیاری «${name}» بە سنووری ${iqd(input.limit)} زیاد کرا`, { customerId: customer.id, limit: input.limit });
  });
  return customer;
}

export async function updateCustomer(id: string, input: CustomerInput, actor: Actor): Promise<Customer> {
  assertInt(input.limit, 'سنووری قەرز');
  let next!: Customer;
  await db.transaction('rw', [db.customers, db.audit, db.outbox], async () => {
    const c = await db.customers.get(id);
    if (!c) fail('missing', 'کڕیار نەدۆزرایەوە');
    const name = cleanText(input.name) || c.name;
    next = { ...c, name, nameNorm: normalizeForSearch(name), phone: cleanPhone(input.phone), note: input.note.trim(), limit: input.limit, updatedAt: Date.now() };
    await put(db.customers, next);
    if (c.limit !== next.limit) {
      await audit(actor, 'debt_limit', `سنووری قەرزی «${name}» گۆڕدرا: ${iqd(c.limit)} ← ${iqd(next.limit)}`, { customerId: id, before: c.limit, after: next.limit });
    }
  });
  return next;
}

export async function setCustomerFrozen(id: string, frozen: boolean, actor: Actor): Promise<void> {
  await db.transaction('rw', [db.customers, db.audit, db.outbox], async () => {
    const c = await db.customers.get(id);
    if (!c) fail('missing', 'کڕیار نەدۆزرایەوە');
    await put(db.customers, { ...c, frozen, updatedAt: Date.now() });
    await audit(actor, frozen ? 'customer_freeze' : 'customer_unfreeze', `هەژماری «${c.name}» ${frozen ? 'ڕاگیرا' : 'کرایەوە'}`, { customerId: id });
  });
}

export async function setCustomerActive(id: string, active: boolean, actor: Actor): Promise<void> {
  await db.transaction('rw', [db.customers, db.audit, db.outbox], async () => {
    const c = await db.customers.get(id);
    if (!c) fail('missing', 'کڕیار نەدۆزرایەوە');
    if (!active && c.balance !== 0) fail('balance', 'کڕیارێک کە قەرزی لەسەرە ناشاردرێتەوە');
    await put(db.customers, { ...c, active, updatedAt: Date.now() });
    await audit(actor, 'customer_active', `«${c.name}» ${active ? 'چالاک کرایەوە' : 'لابرا'}`, { customerId: id });
  });
}

async function addDebtTx(
  customerId: string,
  type: DebtTx['type'],
  amount: number,
  actor: Actor,
  shiftId: string | null,
  note: string,
  schedule: WorkSchedule,
  action: string,
  summary: (c: Customer) => string,
): Promise<DebtTx> {
  const now = Date.now();
  let tx!: DebtTx;
  await db.transaction('rw', [db.customers, db.debtTx, db.shifts, db.audit, db.outbox], async () => {
    const c = await db.customers.get(customerId);
    if (!c) fail('missing', 'کڕیار نەدۆزرایەوە');
    if (type === 'payment' || type === 'writeoff') {
      if (-amount > c.balance) fail('amount', `بڕەکە لە قەرزی «${c.name}» زیاترە (${c.balance})`);
    }
    if (type === 'payment') {
      const shift = shiftId ? await db.shifts.get(shiftId) : undefined;
      if (!shift || shift.status !== 'open') fail('shift', 'بۆ وەرگرتنی پارە شەفتێکی کراوە پێویستە');
    }
    tx = {
      id: newId(),
      customerId,
      type,
      amount,
      at: now,
      businessDate: businessDateOf(now, schedule),
      userId: actor.id,
      userName: actor.name,
      shiftId,
      refId: null,
      note: note.trim(),
    };
    await put(db.debtTx, tx);
    await put(db.customers, { ...c, balance: c.balance + amount, updatedAt: now });
    await audit(actor, action, summary(c), { customerId, amount, shiftId, note: tx.note });
  });
  return tx;
}

export async function recordPayment(customerId: string, amount: number, actor: Actor, shiftId: string, note: string, schedule: WorkSchedule): Promise<DebtTx> {
  assertInt(amount, 'بڕی پارە', 1);
  return addDebtTx(customerId, 'payment', -amount, actor, shiftId, note, schedule, 'debt_payment', (c) => `«${c.name}» ${iqd(amount)} قەرزی دایەوە`);
}

export async function writeOffDebt(customerId: string, amount: number, reason: string, actor: Actor, schedule: WorkSchedule): Promise<DebtTx> {
  assertInt(amount, 'بڕ', 1);
  if (!reason.trim()) fail('reason', 'هۆکاری بەخشین پێویستە');
  return addDebtTx(customerId, 'writeoff', -amount, actor, null, reason, schedule, 'debt_writeoff', (c) => `${iqd(amount)} لە قەرزی «${c.name}» بەخشرا`);
}

export async function addOpeningDebt(customerId: string, amount: number, note: string, actor: Actor, schedule: WorkSchedule): Promise<DebtTx> {
  assertInt(amount, 'بڕ', 1);
  return addDebtTx(customerId, 'opening', amount, actor, null, note || 'قەرزی پێشوو', schedule, 'debt_opening', (c) => `قەرزی پێشووی «${c.name}» تۆمار کرا: ${iqd(amount)}`);
}

export interface StatementRow extends DebtTx {
  running: number;
}

export async function customerStatement(customerId: string): Promise<StatementRow[]> {
  const txs = await db.debtTx.where('customerId').equals(customerId).toArray();
  txs.sort((a, b) => a.at - b.at);
  let running = 0;
  return txs.map((t) => ({ ...t, running: (running += t.amount) }));
}

export interface DebtAging {
  balance: number;
  /** Date of the oldest unpaid purchase, after payments are applied oldest-first. */
  oldestUnpaidDate: string | null;
  ageDays: number;
  bucket: 'none' | 'fresh' | 'warning' | 'old';
}

/** Applies payments to the oldest purchases first and reports how old the remaining debt is. */
export function agingOf(txs: Pick<DebtTx, 'amount' | 'businessDate' | 'at'>[], today: string): DebtAging {
  const sorted = [...txs].sort((a, b) => a.at - b.at);
  const charges: { date: string; left: number }[] = [];
  let credit = 0;
  for (const t of sorted) {
    if (t.amount > 0) charges.push({ date: t.businessDate, left: t.amount });
    else credit += -t.amount;
  }
  for (const c of charges) {
    const used = Math.min(c.left, credit);
    c.left -= used;
    credit -= used;
  }
  const open = charges.filter((c) => c.left > 0);
  const balance = open.reduce((s, c) => s + c.left, 0) - credit;
  if (open.length === 0 || balance <= 0) return { balance: Math.max(balance, 0), oldestUnpaidDate: null, ageDays: 0, bucket: 'none' };
  const ageDays = Math.max(0, daysBetween(open[0].date, today));
  return { balance, oldestUnpaidDate: open[0].date, ageDays, bucket: ageDays < 30 ? 'fresh' : ageDays <= 60 ? 'warning' : 'old' };
}
