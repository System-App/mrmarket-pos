import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellRing,
  CalendarClock,
  ChartColumn,
  ChevronLeft,
  CircleCheck,
  HandCoins,
  HardDrive,
  PackageMinus,
  PackageX,
  TriangleExclamationPoint,
  Wallet,
} from 'lucide-preact';
import { changeRatio, hourly, productStats, summarize } from '../../core/analytics';
import { dayBoundaryMinutes, hoursFor } from '../../core/businessDay';
import { addDays, daysBetween, formatDate, formatMinutes12, parseHHMM, WEEKDAY_NAMES, weekdayOf } from '../../core/dates';
import { formatNumber, formatQty } from '../../core/money';
import { db } from '../../db/db';
import type { Sale } from '../../db/types';
import { backupStatus } from '../../services/backupService';
import { has } from '../session';
import { businessDate, isManager, now, settings } from '../state';
import { allProducts, catalogVersion } from '../catalog';
import { navigate } from '../router';
import { useLive } from '../useLive';
import { BarList, ChartCard, ColumnChart, Legend, SplitBar } from '../components/charts';
import { Money, Num } from '../components/ui';
import { DiffBadge } from './ShiftScreen';

const DAY_MS = 86_400_000;

export function DashboardScreen() {
  const today = businessDate.value;
  const t = now.value;
  const canCost = has('viewCost');

  const data = useLive(async () => {
    const dates = [today, addDays(today, -1), addDays(today, -7)];
    const sales = await db.sales.where('businessDate').anyOf(dates).toArray();
    const returns = await db.returns.where('businessDate').equals(today).toArray();
    const missing = returns.map((r) => r.saleId).filter((id) => !sales.some((s) => s.id === id));
    const extra = missing.length ? await db.sales.bulkGet(missing) : [];
    const payments = await db.debtTx.where('businessDate').equals(today).toArray();
    const customers = await db.customers.toArray();
    const lastShift = (await db.shifts.where('status').equals('closed').reverse().sortBy('number'))[0] ?? null;
    return { sales, returns, extra: extra.filter((s): s is Sale => !!s), payments, customers, lastShift };
  }, [today]);

  const view = useMemo(() => {
    if (!data) return null;
    const byDate = (d: string) => data.sales.filter((s) => s.businessDate === d);
    const todaySales = byDate(today);
    const saleById = new Map([...data.sales, ...data.extra].map((s) => [s.id, s]));
    const sum = summarize(todaySales, data.returns, saleById);
    // Compare with the same point in time yesterday and a week ago.
    const ySales = byDate(addDays(today, -1)).filter((s) => s.createdAt <= t - DAY_MS);
    const wSales = byDate(addDays(today, -7)).filter((s) => s.createdAt <= t - 7 * DAY_MS);
    const yTotal = ySales.reduce((a, s) => a + s.total, 0);
    const wTotal = wSales.reduce((a, s) => a + s.total, 0);
    const hToday = hourly(todaySales);
    const hYesterday = hourly(byDate(addDays(today, -1)));
    const top = productStats(todaySales, data.returns, saleById)
      .filter((p) => p.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);
    const debtIn = data.payments.filter((p) => p.type === 'payment').reduce((a, p) => a - p.amount, 0);
    return { sum, yTotal, wTotal, hToday, hYesterday, top, debtIn };
  }, [data, today, t]);

  // Hours of the business day: opening to closing, widened to any hour that had
  // sales (late sales after midnight still belong to this business day).
  const hours = useMemo(() => {
    const h = hoursFor(today, settings.value.schedule);
    const start = Math.floor(dayBoundaryMinutes(today, settings.value.schedule) / 60); // first hour of the business day
    const order = Array.from({ length: 24 }, (_, i) => (start + i) % 24);
    const pos = (hour: number) => order.indexOf(hour);
    let first = pos(Math.floor(parseHHMM(h.open) / 60));
    let last = pos((Math.ceil((parseHHMM(h.close) % 1440) / 60) + 23) % 24);
    if (last < first) last = 23;
    if (view) {
      for (let i = 0; i < 24; i++) {
        if (view.hToday[order[i]] > 0 || view.hYesterday[order[i]] > 0) {
          first = Math.min(first, i);
          last = Math.max(last, i);
        }
      }
    }
    return order.slice(first, last + 1);
  }, [today, settings.value.schedule, view]);

  if (!view || !data) return <div class="page" />;
  const { sum } = view;

  return (
    <div class="page">
      <div class="page-head">
        <h1 class="dash-date">
          {WEEKDAY_NAMES[weekdayOf(today)]} <Num>{formatDate(today)}</Num>
        </h1>
        <div class="grow" />
        <button class="btn soft" onClick={() => navigate('/reports')}>
          <ChartColumn size={18} /> ڕاپۆرتی زیاتر
        </button>
      </div>

      <div class="dash-top">
        <div class="sign dash-sign">
          <span class="sign-label">فرۆشتنی ئەمڕۆ</span>
          <div class="sign-amount figure">
            <bdi class="num">{formatNumber(sum.net)}</bdi>
            <span class="cur">د.ع</span>
          </div>
          <div class="dash-deltas">
            <Delta label="بە بەراورد بە دوێنێ تا ئەم کاتە" ratio={changeRatio(sum.net, view.yTotal)} />
            <Delta label={`بە بەراورد بە ${WEEKDAY_NAMES[weekdayOf(today)]}ی ڕابردوو`} ratio={changeRatio(sum.net, view.wTotal)} />
          </div>
        </div>
        <Alerts customers={data.customers} lastShift={data.lastShift} />
      </div>

      <div class="card kpi-strip">
        <Tile label="ژمارەی وەسڵ" value={<Num>{formatNumber(sum.count)}</Num>} />
        <Tile label="تێکڕای هەر وەسڵێک" value={<Money value={sum.avgBasket} />} />
        {canCost ? (
          <Tile
            label="قازانجی ئەمڕۆ"
            value={<Money value={sum.profit} />}
            hint={sum.net > 0 && sum.costCoverage < 0.95 ? `تەنها ${Math.round(sum.costCoverage * 100)}%ی فرۆشتن نرخی کڕینی هەیە` : undefined}
          />
        ) : (
          <Tile label="دانەی فرۆشراو" value={<Num>{formatQty(sum.items * 1000)}</Num>} />
        )}
        <Tile label="گەڕاندنەوە" value={<Money value={sum.returns} />} tone={sum.returns > 0 ? 'bad' : undefined} />
      </div>

      <div class="dash-grid">
        <ChartCard
          title="فرۆشتن بەپێی کاتژمێر"
          extra={
            <Legend
              series={[
                { name: 'ئەمڕۆ', tone: 'primary' },
                { name: 'دوێنێ', tone: 'muted' },
              ]}
            />
          }
          chart={
            <ColumnChart
              ariaLabel="فرۆشتن بەپێی کاتژمێر، ئەمڕۆ و دوێنێ"
              labels={hours.map((h) => formatMinutes12(h * 60).replace(':00', ''))}
              series={[
                { name: 'ئەمڕۆ', tone: 'primary', values: hours.map((h) => view.hToday[h]) },
                { name: 'دوێنێ', tone: 'muted', values: hours.map((h) => view.hYesterday[h]) },
              ]}
            />
          }
          table={
            <table class="table">
              <thead>
                <tr>
                  <th>کات</th>
                  <th class="end">ئەمڕۆ</th>
                  <th class="end">دوێنێ</th>
                </tr>
              </thead>
              <tbody>
                {hours.map((h) => (
                  <tr key={h}>
                    <td>
                      <Num>{formatMinutes12(h * 60)}</Num>
                    </td>
                    <td class="end">
                      <Money value={view.hToday[h]} />
                    </td>
                    <td class="end">
                      <Money value={view.hYesterday[h]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        />
        <div class="col" style={{ gap: 14 }}>
          <div class="card">
            <div class="card-head">
              <Wallet size={18} /> <span class="grow">پارەدان</span>
            </div>
            <div class="card-body">
              <SplitBar
                parts={[
                  { name: 'کاش', value: sum.cash, tone: 'primary' },
                  { name: 'قەرز', value: sum.credit, tone: 'accent' },
                ]}
              />
              <div class="totals-row" style={{ marginTop: 12 }}>
                <span class="row" style={{ gap: 6 }}>
                  <HandCoins size={16} /> پارەی قەرز وەرگیراو
                </span>
                <b>
                  <Money value={view.debtIn} />
                </b>
              </div>
              {sum.discount > 0 && (
                <div class="totals-row" style={{ marginTop: 6 }}>
                  <span>داشکاندن</span>
                  <b>
                    <Money value={sum.discount} />
                  </b>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <ChartCard
          title="10 کاڵای پڕفرۆشی ئەمڕۆ"
          chart={
            <BarList
              empty="هێشتا هیچ فرۆشتنێک نییە"
              rows={view.top.map((p) => ({
                key: p.productId,
                label: p.name,
                hint: `${formatQty(p.qtyMilli)} ${p.unit === 'kg' ? 'کیلۆ' : 'دانە'}`,
                value: p.revenue,
              }))}
            />
          }
          table={
            <table class="table">
              <thead>
                <tr>
                  <th>کاڵا</th>
                  <th class="end">بڕ</th>
                  <th class="end">فرۆشتن</th>
                  {canCost && <th class="end">قازانج</th>}
                </tr>
              </thead>
              <tbody>
                {view.top.map((p) => (
                  <tr key={p.productId}>
                    <td>{p.name}</td>
                    <td class="end">
                      <Num>{formatQty(p.qtyMilli)}</Num>
                    </td>
                    <td class="end">
                      <Money value={p.revenue} />
                    </td>
                    {canCost && <td class="end">{p.costKnown ? <Money value={p.profit} /> : '—'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          }
        />
      </div>
    </div>
  );
}

function Delta({ label, ratio }: { label: string; ratio: number | null }) {
  if (ratio === null)
    return (
      <span class="delta none">
        <span class="delta-pill">—</span>
        <span class="delta-label">{label}</span>
      </span>
    );
  const up = ratio >= 0;
  return (
    <span class={`delta ${up ? 'up' : 'down'}`} title={label}>
      <span class="delta-pill">
        {up ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
        <bdi class="num">{Math.abs(Math.round(ratio * 100))}%</bdi>
      </span>
      <span class="delta-label">{label}</span>
    </span>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: ComponentChildren; hint?: string; tone?: 'bad' }) {
  return (
    <div class="stat">
      <span class="label">{label}</span>
      <span class={`value ${tone === 'bad' ? 'danger-text' : ''}`}>{value}</span>
      {hint && <span class="hint">{hint}</span>}
    </div>
  );
}

function Alerts({ customers, lastShift }: { customers: { balance: number; limit: number; active: boolean; frozen: boolean }[]; lastShift: { difference: number | null; number: number } | null }) {
  catalogVersion.value;
  const today = businessDate.value;
  const s = settings.value;
  const products = allProducts().filter((p) => p.active);
  const out = products.filter((p) => p.stockTracked && p.stockMilli <= 0).length;
  const low = products.filter((p) => p.stockTracked && p.minStockMilli > 0 && p.stockMilli > 0 && p.stockMilli <= p.minStockMilli).length;
  const expiring = products.filter((p) => p.expiry && daysBetween(today, p.expiry) <= s.stock.expiryWarnDays).length;
  const nearLimit = customers.filter((c) => c.active && c.limit > 0 && c.balance >= (c.limit * s.debt.warnPercent) / 100).length;
  const b = backupStatus.value;
  const firstDays = Number(today.slice(8)) <= 3 && customers.some((c) => c.active && c.balance > 0);

  const items: { icon: ComponentChildren; text: ComponentChildren; to?: string; tone: 'bad' | 'warn' | 'info' }[] = [];
  if (isManager.value && b.state !== 'ok' && b.state !== 'busy') items.push({ icon: <HardDrive size={18} />, text: b.message, to: '/settings/backup', tone: 'bad' });
  if (out) items.push({ icon: <PackageX size={18} />, text: `${formatNumber(out)} کاڵا لە کۆگادا نەماوە`, to: '/products?filter=out', tone: 'bad' });
  if (low) items.push({ icon: <PackageMinus size={18} />, text: `${formatNumber(low)} کاڵا کەم ماوە`, to: '/products?filter=low', tone: 'warn' });
  if (expiring) items.push({ icon: <CalendarClock size={18} />, text: `${formatNumber(expiring)} کاڵا نزیکە لە بەسەرچوون`, to: '/products?filter=expiring', tone: 'warn' });
  if (nearLimit) items.push({ icon: <HandCoins size={18} />, text: `${formatNumber(nearLimit)} کڕیار نزیکی سنووری قەرزن`, to: '/customers', tone: 'warn' });
  if (firstDays) items.push({ icon: <BellRing size={18} />, text: 'سەرەتای مانگە: قەرزدارەکان بیر بخەرەوە', to: '/customers', tone: 'info' });
  if (lastShift && (lastShift.difference ?? 0) !== 0)
    items.push({
      icon: <Wallet size={18} />,
      text: (
        <span>
          شەفتی <Num>{lastShift.number}</Num> جیاوازیی پارەی هەبوو <DiffBadge value={lastShift.difference ?? 0} />
        </span>
      ),
      to: '/shift',
      tone: 'warn',
    });

  return (
    <div class="card attention">
      <div class="card-head">
        <TriangleExclamationPoint size={18} /> <span class="grow">پێویستی بە سەرنجە</span>
        {items.length > 0 && <span class="badge orange">{formatNumber(items.length)}</span>}
      </div>
      <div class="attention-list">
        {items.length === 0 ? (
          <div class="attention-ok">
            <CircleCheck size={28} />
            <span>هەموو شتێک ڕێکە</span>
          </div>
        ) : (
          items.map((it, i) => (
            <button key={i} class={`alert-item ${it.tone}`} onClick={() => it.to && navigate(it.to)}>
              <span class="alert-icon">{it.icon}</span>
              <span class="grow">{it.text}</span>
              <ChevronLeft size={18} class="alert-go" />
            </button>
          ))
        )}
      </div>
    </div>
  );
}
