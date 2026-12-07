// Sample data for previewing the phone app without Firebase (open m/?demo=1).
import { addDays, ymdOf } from '../core/dates';
import type { CloudDay, CloudSnapshot, CloudTrend } from '../services/cloudSummary';
import type { StoreState } from './cloud';

export const isDemo = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo');

function day(date: string, scale: number): CloudDay {
  const hourly = Array.from({ length: 24 }, (_, h) => (h >= 8 && h <= 23 ? Math.round((Math.sin((h - 8) / 2.4) + 1.3) * 42_000 * scale) : h === 0 ? Math.round(18_000 * scale) : 0));
  const net = hourly.reduce((a, b) => a + b, 0);
  return {
    date,
    hours: { open: '08:00', close: '23:00', label: 'زستان' },
    net,
    gross: net + 6_000,
    count: Math.round(net / 6_400),
    cash: Math.round(net * 0.86),
    credit: net - Math.round(net * 0.86),
    discount: 2_500,
    returns: 6_000,
    profit: Math.round(net * 0.17),
    costCoverage: 0.91,
    items: Math.round(net / 1_900),
    avgBasket: 6_400,
    hourly,
    top: [
      ['پیپسی 330ml', 96, 72_000],
      ['نانی سەمون', 140, 70_000],
      ['شیری کاڵە 1L', 31, 46_500],
      ['چیپسی لەیز گەورە', 28, 42_000],
      ['ئاوی 1.5L', 54, 27_000],
      ['هێلکە (30)', 4, 26_000],
      ['شیرینی کێکی', 19, 19_000],
      ['شامپۆی هێد', 3, 13_500],
    ].map(([name, qty, revenue]) => ({ name: String(name), unit: 'pc' as const, qty: Number(qty), revenue: Math.round(Number(revenue) * scale), profit: Math.round(Number(revenue) * 0.18) })),
    cashiers: [
      { name: 'ئاری', count: 61, net: Math.round(net * 0.58) },
      { name: 'سەروەر', count: 44, net: net - Math.round(net * 0.58) },
    ],
    categories: [],
    debtIn: 35_000,
    writeoffs: 0,
    shifts: [{ number: 41, status: 'open', openedBy: 'ئاری', openedAt: Date.now() - 6 * 3_600_000, closedBy: null, closedAt: null, sales: net, expected: net + 50_000, counted: null, difference: null }],
    controls: { line_removed: 3, cart_cleared: 0, discount: 2, price_override: 1, open_price: 4, approval: 2, debt_writeoff: 0, returns: 1 },
  };
}

export function demoData(): { state: StoreState; snap: CloudSnapshot; trend: CloudTrend; today: CloudDay; yesterday: CloudDay } {
  const today = ymdOf(new Date());
  const trend: CloudTrend = {
    days: Array.from({ length: 90 }, (_, i) => {
      const d = addDays(today, -89 + i);
      const net = Math.round(520_000 + Math.sin(i / 3) * 90_000 + (i % 7 === 5 ? 160_000 : 0));
      return { d, net, count: Math.round(net / 6_400), profit: Math.round(net * 0.17) };
    }),
  };
  return {
    state: { lastPushAt: Date.now() - 4 * 60_000, laptopAt: Date.now(), businessDate: today, market: 'MR Market', appVersion: __APP_VERSION__ },
    snap: {
      businessDate: today,
      market: 'MR Market',
      openShift: { number: 41, openedBy: 'ئاری', openedAt: Date.now() - 6 * 3_600_000, sales: 410_000, expectedCash: 495_000 },
      debt: {
        total: 1_245_000,
        debtors: 9,
        old: 315_000,
        list: [
          { name: 'هاوڕێ ئەحمەد', phone: '07501234567', balance: 315_000, limit: 300_000, ageDays: 74, bucket: 'old' },
          { name: 'کاک ڕێبوار', phone: '07701112233', balance: 240_000, limit: 300_000, ageDays: 41, bucket: 'warning' },
          { name: 'دایکی سارا', phone: '', balance: 180_000, limit: 250_000, ageDays: 12, bucket: 'fresh' },
          { name: 'مامۆستا کاروان', phone: '07504445566', balance: 95_000, limit: 200_000, ageDays: 6, bucket: 'fresh' },
        ],
      },
      stock: {
        out: 3,
        low: 7,
        expiring: 2,
        value: 8_450_000,
        lowList: [
          { name: 'شیری کاڵە 1L', stock: 0, min: 10, unit: 'دانە' },
          { name: 'پیپسی 330ml', stock: 6, min: 24, unit: 'دانە' },
          { name: 'برنجی تەشریب', stock: 2, min: 5, unit: 'دانە' },
        ],
        expList: [
          { name: 'ماستی کوردستان', expiry: addDays(today, 2), days: 2 },
          { name: 'کێکی شوکولاتە', expiry: addDays(today, -1), days: -1 },
        ],
        shopping: [
          { name: 'پیپسی 330ml', suggest: 120, stock: 6, unit: 'دانە' },
          { name: 'نانی سەمون', suggest: 300, stock: null, unit: 'دانە' },
          { name: 'شیری کاڵە 1L', suggest: 40, stock: 0, unit: 'دانە' },
        ],
      },
      backup: { state: 'ok', lastAt: Date.now() - 9 * 60_000, message: 'باک-ئەپ ئامادەیە' },
    },
    trend,
    today: day(today, 0.78),
    yesterday: day(addDays(today, -1), 1),
  };
}
