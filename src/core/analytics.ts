// Pure sales arithmetic shared by the dashboard, the reports and the phone app.
// All money is integer dinars; costs that are unknown (0) are left out of
// profit and reported as "cost coverage" so a missing cost never fakes a profit.
import type { ReturnDoc, Sale, SaleLine } from '../db/types';

export interface SalesSummary {
  count: number;
  /** Sum of sale totals (after discounts). */
  gross: number;
  cash: number;
  credit: number;
  discount: number;
  /** Refunded amount of returns in the period. */
  returns: number;
  /** gross - returns */
  net: number;
  /** Profit of lines whose cost is known, net of their share of discounts and of returns. */
  profit: number;
  /** Revenue of lines with a known cost, net of discounts (base for the margin). */
  knownRevenue: number;
  /** Share of revenue whose cost is known, 0..1. */
  costCoverage: number;
  /** Pieces sold (kg lines count as one item each). */
  items: number;
  /** net / count */
  avgBasket: number;
}

/** Cost of one sale line (0 when the cost is unknown). */
export function lineCost(l: Pick<SaleLine, 'unitCost' | 'qtyMilli'>, qtyMilli = l.qtyMilli): number {
  return l.unitCost > 0 ? Math.round((l.unitCost * qtyMilli) / 1000) : 0;
}

/** Share of a sale's discount that belongs to an amount of its subtotal. */
function discountShare(sale: Pick<Sale, 'subtotal' | 'discount'>, amount: number): number {
  return sale.subtotal > 0 ? (sale.discount * amount) / sale.subtotal : 0;
}

export function saleProfit(sale: Sale): { profit: number; knownRevenue: number } {
  let known = 0;
  let cost = 0;
  for (const l of sale.lines) {
    if (l.unitCost > 0) {
      known += l.total;
      cost += lineCost(l);
    }
  }
  const revenue = known - discountShare(sale, known);
  return { profit: Math.round(revenue - cost), knownRevenue: Math.round(revenue) };
}

/** Profit taken back by a return (refund minus the cost of goods that came back). */
export function returnProfit(ret: ReturnDoc, sale: Sale | undefined): { profit: number; knownRevenue: number } {
  if (!sale) return { profit: 0, knownRevenue: 0 };
  let profit = 0;
  let known = 0;
  for (const rl of ret.lines) {
    const line = sale.lines.find((l) => l.key === rl.key);
    if (!line || line.unitCost <= 0) continue;
    known += rl.amount;
    // Goods not put back on the shelf are lost, so their cost is not recovered.
    profit += rl.amount - (rl.restock ? lineCost(line, rl.qtyMilli) : 0);
  }
  return { profit, knownRevenue: known };
}

export function summarize(sales: Sale[], returns: ReturnDoc[] = [], saleById: Map<string, Sale> = new Map()): SalesSummary {
  let gross = 0;
  let cash = 0;
  let credit = 0;
  let discount = 0;
  let profit = 0;
  let knownRevenue = 0;
  let items = 0;
  for (const s of sales) {
    gross += s.total;
    cash += s.cashPart;
    credit += s.creditPart;
    discount += s.discount;
    const p = saleProfit(s);
    profit += p.profit;
    knownRevenue += p.knownRevenue;
    for (const l of s.lines) items += l.unit === 'kg' ? 1 : (l.qtyMilli * l.packSize) / 1000;
  }
  let refunded = 0;
  for (const r of returns) {
    refunded += r.total;
    const rp = returnProfit(r, saleById.get(r.saleId));
    profit -= rp.profit;
    knownRevenue -= rp.knownRevenue;
  }
  const net = gross - refunded;
  return {
    count: sales.length,
    gross,
    cash,
    credit,
    discount,
    returns: refunded,
    net,
    profit,
    knownRevenue,
    costCoverage: net > 0 ? Math.max(0, Math.min(1, knownRevenue / net)) : 0,
    items: Math.round(items * 1000) / 1000,
    avgBasket: sales.length ? Math.round(net / sales.length) : 0,
  };
}

/** Sales total for each clock hour 0..23. */
export function hourly(sales: Pick<Sale, 'createdAt' | 'total'>[]): number[] {
  const out = new Array<number>(24).fill(0);
  for (const s of sales) out[new Date(s.createdAt).getHours()] += s.total;
  return out;
}

export interface ProductStat {
  productId: string;
  name: string;
  unit: 'pc' | 'kg';
  /** Pieces x1000 (packs expanded) or grams, net of returns. */
  qtyMilli: number;
  revenue: number;
  profit: number;
  costKnown: boolean;
}

/** Per-product totals. Open-price lines (no product) are grouped by name. */
export function productStats(sales: Sale[], returns: ReturnDoc[] = [], saleById: Map<string, Sale> = new Map()): ProductStat[] {
  const map = new Map<string, ProductStat>();
  const keyOf = (l: Pick<SaleLine, 'productId' | 'name'>) => l.productId ?? `open:${l.name}`;
  for (const s of sales) {
    for (const l of s.lines) {
      const k = keyOf(l);
      const st = map.get(k) ?? { productId: k, name: l.name, unit: l.unit, qtyMilli: 0, revenue: 0, profit: 0, costKnown: true };
      const revenue = l.total - discountShare(s, l.total);
      st.qtyMilli += l.qtyMilli * (l.unit === 'kg' ? 1 : l.packSize);
      st.revenue += revenue;
      if (l.unitCost > 0) st.profit += revenue - lineCost(l);
      else st.costKnown = false;
      map.set(k, st);
    }
  }
  for (const r of returns) {
    const sale = saleById.get(r.saleId);
    for (const rl of r.lines) {
      const st = map.get(rl.productId ?? `open:${rl.name}`);
      if (!st) continue;
      st.qtyMilli -= rl.qtyMilli * (rl.unit === 'kg' ? 1 : rl.packSize);
      st.revenue -= rl.amount;
      const line = sale?.lines.find((l) => l.key === rl.key);
      if (line && line.unitCost > 0) st.profit -= rl.amount - (rl.restock ? lineCost(line, rl.qtyMilli) : 0);
    }
  }
  return [...map.values()].map((s) => ({ ...s, revenue: Math.round(s.revenue), profit: Math.round(s.profit) }));
}

/** Groups a list of values by key, summing a number. */
export function sumBy<T>(items: T[], key: (t: T) => string, value: (t: T) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    m.set(k, (m.get(k) ?? 0) + value(it));
  }
  return m;
}

/** Percentage change, or null when there is nothing to compare with. */
export function changeRatio(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return (current - previous) / previous;
}

/**
 * Suggested quantity to order: average daily sales over `days`, times the days
 * to cover, minus what is on the shelf. Untracked stock counts as zero.
 */
export function suggestedOrder(soldMilliInPeriod: number, days: number, coverDays: number, stockMilli: number): number {
  const daily = soldMilliInPeriod / Math.max(1, days);
  const need = daily * coverDays - Math.max(0, stockMilli);
  return need > 0 ? Math.ceil(need / 1000) * 1000 : 0;
}
