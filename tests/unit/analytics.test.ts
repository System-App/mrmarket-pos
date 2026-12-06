import { describe, expect, it } from 'vitest';
import { changeRatio, hourly, productStats, saleProfit, suggestedOrder, summarize } from '../../src/core/analytics';
import type { ReturnDoc, Sale, SaleLine } from '../../src/db/types';

function line(p: Partial<SaleLine>): SaleLine {
  return {
    key: p.key ?? 'k',
    productId: 'productId' in p ? (p.productId as string | null) : 'p1',
    name: p.name ?? 'Item',
    barcode: null,
    unit: p.unit ?? 'pc',
    packSize: p.packSize ?? 1,
    qtyMilli: p.qtyMilli ?? 1000,
    unitPrice: p.unitPrice ?? 1000,
    total: p.total ?? 1000,
    unitCost: p.unitCost ?? 0,
    originalPrice: null,
    returnedMilli: 0,
    note: null,
  };
}

function sale(lines: SaleLine[], extra: Partial<Sale> = {}): Sale {
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const discount = extra.discount ?? 0;
  const total = subtotal - discount;
  return {
    id: extra.id ?? 's1',
    number: 1,
    createdAt: extra.createdAt ?? new Date(2026, 11, 6, 10, 15).getTime(),
    businessDate: '2026-12-06',
    userId: 'u',
    userName: 'U',
    shiftId: 'sh',
    lines,
    subtotal,
    discount,
    total,
    cashPart: extra.creditPart ? total - extra.creditPart : total,
    cashReceived: total,
    change: 0,
    creditPart: extra.creditPart ?? 0,
    customerId: null,
    customerName: null,
    approvals: [],
    returnedTotal: 0,
    status: 'done',
  };
}

describe('analytics', () => {
  it('computes profit only from lines with a known cost, net of discount share', () => {
    const s = sale(
      [
        line({ key: 'a', total: 3000, qtyMilli: 3000, unitPrice: 1000, unitCost: 600 }),
        line({ key: 'b', productId: 'p2', total: 1000, unitCost: 0 }),
      ],
      { discount: 400 },
    );
    // known revenue 3000 - 300 discount share = 2700; cost 1800
    expect(saleProfit(s)).toEqual({ profit: 900, knownRevenue: 2700 });
    const sum = summarize([s]);
    expect(sum.gross).toBe(3600);
    expect(sum.profit).toBe(900);
    expect(sum.costCoverage).toBeCloseTo(2700 / 3600, 5);
    expect(sum.items).toBe(4);
    expect(sum.avgBasket).toBe(3600);
  });

  it('takes returns off revenue and profit; lost goods keep their cost', () => {
    const s = sale([line({ key: 'a', total: 4000, qtyMilli: 4000, unitCost: 500 })]);
    const ret: ReturnDoc = {
      id: 'r', number: 1, saleId: 's1', saleNumber: 1, createdAt: 0, businessDate: '2026-12-06', userId: 'u', userName: 'U', shiftId: 'sh',
      lines: [{ key: 'a', productId: 'p1', name: 'Item', unit: 'pc', packSize: 1, qtyMilli: 1000, amount: 1000, restock: false }],
      total: 1000, cashRefund: 1000, debtReduce: 0, customerId: null, reason: 'x', approvals: [],
    };
    const sum = summarize([s], [ret], new Map([[s.id, s]]));
    expect(sum.net).toBe(3000);
    // sale profit 4000-2000 = 2000; damaged return takes back the full 1000 refund
    expect(sum.profit).toBe(1000);
    const restocked = { ...ret, lines: [{ ...ret.lines[0], restock: true }] };
    expect(summarize([s], [restocked], new Map([[s.id, s]])).profit).toBe(1500);
    const stats = productStats([s], [restocked], new Map([[s.id, s]]));
    expect(stats[0].qtyMilli).toBe(3000);
    expect(stats[0].revenue).toBe(3000);
    expect(stats[0].profit).toBe(1500);
  });

  it('expands packs into pieces and groups open-price lines by name', () => {
    const s = sale([
      line({ key: 'a', packSize: 12, qtyMilli: 2000, total: 24000 }),
      line({ key: 'b', productId: null, name: 'Bag', total: 250 }),
      line({ key: 'c', productId: null, name: 'Bag', total: 250 }),
    ]);
    const stats = productStats([s]);
    expect(stats.find((x) => x.productId === 'p1')!.qtyMilli).toBe(24000);
    expect(stats.find((x) => x.name === 'Bag')!.revenue).toBe(500);
    expect(summarize([s]).items).toBe(26);
  });

  it('buckets by hour and compares periods', () => {
    const a = sale([line({})], { createdAt: new Date(2026, 11, 6, 9, 59).getTime() });
    const b = sale([line({ total: 2000 })], { createdAt: new Date(2026, 11, 6, 23, 1).getTime() });
    const h = hourly([a, b]);
    expect(h[9]).toBe(1000);
    expect(h[23]).toBe(2000);
    expect(changeRatio(150, 100)).toBeCloseTo(0.5);
    expect(changeRatio(10, 0)).toBeNull();
  });

  it('suggests whole units to order', () => {
    // sold 28 in 14 days = 2/day, cover 14 days = 28, 5 on the shelf -> 23
    expect(suggestedOrder(28000, 14, 14, 5000)).toBe(23000);
    expect(suggestedOrder(1000, 14, 14, 0)).toBe(1000);
    expect(suggestedOrder(1000, 14, 14, 9000)).toBe(0);
    expect(suggestedOrder(10000, 14, 14, -3000)).toBe(10000);
  });
});
