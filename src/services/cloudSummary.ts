// Builds the small documents the manager's phone reads: one per business day,
// one "current state" snapshot and one trend. The phone never reads raw rows,
// so each refresh costs only a handful of reads.
import { hourly, productStats, summarize, suggestedOrder } from '../core/analytics';
import { businessDateOf, hoursFor } from '../core/businessDay';
import { addDays, daysBetween } from '../core/dates';
import { db } from '../db/db';
import { agingOf } from '../db/customers';
import { computeShiftTotals, expectedCashOf } from '../db/shifts';
import type { Product, Sale, Settings } from '../db/types';

export interface CloudDay {
  date: string;
  hours: { open: string; close: string; label: string };
  net: number;
  gross: number;
  count: number;
  cash: number;
  credit: number;
  discount: number;
  returns: number;
  profit: number;
  costCoverage: number;
  items: number;
  avgBasket: number;
  hourly: number[];
  top: { name: string; unit: 'pc' | 'kg'; qty: number; revenue: number; profit: number | null }[];
  cashiers: { name: string; count: number; net: number }[];
  categories: { name: string; revenue: number }[];
  debtIn: number;
  writeoffs: number;
  shifts: { number: number; status: string; openedBy: string; openedAt: number; closedBy: string | null; closedAt: number | null; sales: number; expected: number | null; counted: number | null; difference: number | null }[];
  controls: Record<string, number>;
}

export interface CloudSnapshot {
  businessDate: string;
  market: string;
  openShift: { number: number; openedBy: string; openedAt: number; sales: number; expectedCash: number } | null;
  debt: { total: number; debtors: number; old: number; list: { name: string; phone: string; balance: number; limit: number; ageDays: number; bucket: string }[] };
  stock: {
    out: number;
    low: number;
    expiring: number;
    value: number;
    lowList: { name: string; stock: number; min: number; unit: string }[];
    expList: { name: string; expiry: string; days: number }[];
    shopping: { name: string; suggest: number; stock: number | null; unit: string }[];
  };
  backup: { state: string; lastAt: number | null; message: string };
}

export interface CloudTrend {
  days: { d: string; net: number; count: number; profit: number }[];
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const list = m.get(k);
    if (list) list.push(it);
    else m.set(k, [it]);
  }
  return m;
}

const CONTROL = ['line_removed', 'cart_cleared', 'discount', 'price_override', 'open_price', 'approval', 'debt_writeoff'];

export async function buildDay(date: string, settings: Settings, categoryName: (p: Product | undefined) => string): Promise<CloudDay> {
  const sales = await db.sales.where('businessDate').equals(date).toArray();
  const returns = await db.returns.where('businessDate').equals(date).toArray();
  const ids = new Set(sales.map((s) => s.id));
  const missing = [...new Set(returns.map((r) => r.saleId).filter((id) => !ids.has(id)))];
  const extra = (missing.length ? await db.sales.bulkGet(missing) : []).filter((s): s is Sale => !!s);
  const saleById = new Map([...sales, ...extra].map((s) => [s.id, s]));
  const sum = summarize(sales, returns, saleById);
  const stats = productStats(sales, returns, saleById);
  const products = new Map((await db.products.bulkGet([...new Set(stats.map((p) => p.productId).filter((id) => !id.startsWith('open:')))])).filter((p): p is Product => !!p).map((p) => [p.id, p]));

  const cashiers = new Map<string, { name: string; count: number; net: number }>();
  for (const s of sales) {
    const c = cashiers.get(s.userId) ?? { name: s.userName, count: 0, net: 0 };
    c.count++;
    c.net += s.total;
    cashiers.set(s.userId, c);
  }
  for (const r of returns) {
    const c = cashiers.get(saleById.get(r.saleId)?.userId ?? '');
    if (c) c.net -= r.total;
  }
  const cats = new Map<string, number>();
  for (const p of stats) {
    const name = p.productId.startsWith('open:') ? 'کاڵای گشتی' : categoryName(products.get(p.productId));
    cats.set(name, (cats.get(name) ?? 0) + p.revenue);
  }
  const txs = await db.debtTx.where('businessDate').equals(date).toArray();
  const shifts = await db.shifts.where('businessDate').equals(date).toArray();
  const shiftRows = [];
  for (const sh of shifts.sort((a, b) => a.number - b.number)) {
    const totals = sh.totals ?? (await computeShiftTotals(sh.id));
    shiftRows.push({
      number: sh.number,
      status: sh.status,
      openedBy: sh.openedByName,
      openedAt: sh.openedAt,
      closedBy: sh.closedByName,
      closedAt: sh.closedAt,
      sales: totals.salesTotal,
      expected: sh.status === 'closed' ? sh.expectedCash : expectedCashOf(sh.openingCash, totals),
      counted: sh.countedCash,
      difference: sh.difference,
    });
  }
  // Loss-prevention counts from the audit log of this business day.
  const start = new Date(date + 'T00:00:00').getTime() - 6 * 3_600_000;
  const audits = await db.audit.where('at').between(start, start + 36 * 3_600_000).toArray();
  const controls: Record<string, number> = Object.fromEntries(CONTROL.map((a) => [a, 0]));
  for (const a of audits) if (CONTROL.includes(a.action) && businessDateOf(a.at, settings.schedule) === date) controls[a.action]++;
  controls.returns = returns.length;

  const h = hoursFor(date, settings.schedule);
  return {
    date,
    hours: { open: h.open, close: h.close, label: h.label },
    net: sum.net,
    gross: sum.gross,
    count: sum.count,
    cash: sum.cash,
    credit: sum.credit,
    discount: sum.discount,
    returns: sum.returns,
    profit: sum.profit,
    costCoverage: Math.round(sum.costCoverage * 1000) / 1000,
    items: sum.items,
    avgBasket: sum.avgBasket,
    hourly: hourly(sales),
    top: stats
      .filter((p) => p.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20)
      .map((p) => ({ name: p.name, unit: p.unit, qty: p.qtyMilli / 1000, revenue: p.revenue, profit: p.costKnown ? p.profit : null })),
    cashiers: [...cashiers.values()].sort((a, b) => b.net - a.net),
    categories: [...cats.entries()].map(([name, revenue]) => ({ name, revenue })).sort((a, b) => b.revenue - a.revenue).slice(0, 15),
    debtIn: txs.filter((t) => t.type === 'payment').reduce((a, t) => a - t.amount, 0),
    writeoffs: txs.filter((t) => t.type === 'writeoff').reduce((a, t) => a - t.amount, 0),
    shifts: shiftRows,
    controls,
  };
}

export async function buildSnapshot(today: string, settings: Settings, backup: { state: string; lastAt: number | null; message: string }): Promise<CloudSnapshot> {
  const customers = (await db.customers.toArray()).filter((c) => c.active);
  const txs = await db.debtTx.toArray();
  const byCustomer = groupBy(txs, (t) => t.customerId);
  const debtors = customers
    .filter((c) => c.balance > 0)
    .map((c) => ({ c, ag: agingOf(byCustomer.get(c.id) ?? [], today) }))
    .sort((a, b) => b.c.balance - a.c.balance);

  const products = (await db.products.toArray()).filter((p) => p.active);
  const s = settings.stock;
  const unit = (p: Product) => (p.unit === 'kg' ? 'کیلۆ' : 'دانە');
  const out = products.filter((p) => p.stockTracked && p.stockMilli <= 0);
  const low = products.filter((p) => p.stockTracked && p.stockMilli > 0 && p.minStockMilli > 0 && p.stockMilli <= p.minStockMilli);
  const exp = products.filter((p) => p.expiry && daysBetween(today, p.expiry) <= s.expiryWarnDays).sort((a, b) => (a.expiry! < b.expiry! ? -1 : 1));
  const recent = await db.sales.where('businessDate').between(addDays(today, -s.shoppingDays + 1), today, true, true).toArray();
  const sold = new Map<string, number>();
  for (const sale of recent) for (const l of sale.lines) if (l.productId) sold.set(l.productId, (sold.get(l.productId) ?? 0) + l.qtyMilli * (l.unit === 'kg' ? 1 : l.packSize));
  const shopping = products
    .map((p) => ({ p, sold: sold.get(p.id) ?? 0, order: suggestedOrder(sold.get(p.id) ?? 0, s.shoppingDays, s.shoppingDays, p.stockTracked ? p.stockMilli : 0) }))
    .filter((x) => x.sold > 0 && x.order > 0)
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 80);

  const shift = await db.shifts.where('status').equals('open').first();
  let openShift: CloudSnapshot['openShift'] = null;
  if (shift) {
    const t = await computeShiftTotals(shift.id);
    openShift = { number: shift.number, openedBy: shift.openedByName, openedAt: shift.openedAt, sales: t.salesTotal, expectedCash: expectedCashOf(shift.openingCash, t) };
  }

  return {
    businessDate: today,
    market: settings.market.name,
    openShift,
    debt: {
      total: debtors.reduce((a, d) => a + d.c.balance, 0),
      debtors: debtors.length,
      old: debtors.reduce((a, d) => a + (d.ag.bucket === 'old' ? d.c.balance : 0), 0),
      list: debtors.slice(0, 150).map(({ c, ag }) => ({ name: c.name, phone: c.phone, balance: c.balance, limit: c.limit, ageDays: ag.ageDays, bucket: ag.bucket })),
    },
    stock: {
      out: out.length,
      low: low.length,
      expiring: exp.length,
      value: products.filter((p) => p.stockTracked && p.stockMilli > 0).reduce((a, p) => a + Math.round((p.stockMilli * p.cost) / 1000), 0),
      lowList: [...out, ...low].slice(0, 80).map((p) => ({ name: p.name, stock: p.stockMilli / 1000, min: p.minStockMilli / 1000, unit: unit(p) })),
      expList: exp.slice(0, 80).map((p) => ({ name: p.name, expiry: p.expiry!, days: daysBetween(today, p.expiry!) })),
      shopping: shopping.map(({ p, order }) => ({ name: p.name, suggest: order / 1000, stock: p.stockTracked ? p.stockMilli / 1000 : null, unit: unit(p) })),
    },
    backup,
  };
}

/** Daily totals for the last `days` business days (the phone's trend chart). */
export async function buildTrend(today: string, days = 90): Promise<CloudTrend> {
  const from = addDays(today, -days + 1);
  const sales = await db.sales.where('businessDate').between(from, today, true, true).toArray();
  const returns = await db.returns.where('businessDate').between(from, today, true, true).toArray();
  const saleById = new Map(sales.map((s) => [s.id, s]));
  const salesByDay = groupBy(sales, (s) => s.businessDate);
  const returnsByDay = groupBy(returns, (r) => r.businessDate);
  const out: CloudTrend['days'] = [];
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const s = summarize(salesByDay.get(d) ?? [], returnsByDay.get(d) ?? [], saleById);
    if (s.count || s.returns) out.push({ d, net: s.net, count: s.count, profit: s.profit });
  }
  return { days: out };
}
