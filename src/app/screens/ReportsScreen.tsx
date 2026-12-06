import type { ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import {
  Boxes,
  ChartColumn,
  ClipboardList,
  Download,
  FileDown,
  HandCoins,
  ImageDown,
  Package,
  ShieldAlert,
  ShoppingBasket,
  Wallet,
} from 'lucide-preact';
import { hourly, productStats, suggestedOrder, summarize, type ProductStat } from '../../core/analytics';
import { businessDateOf as businessDateOfTs } from '../../core/businessDay';
import { addDays, dateFromYmd, daysBetween, formatDate, formatDateTime, formatMinutes12, WEEKDAY_NAMES, weekdayOf } from '../../core/dates';
import { formatNumber, formatQty } from '../../core/money';
import { matchesQuery, normalizeForSearch } from '../../core/text';
import { buildXlsx, type Cell } from '../../core/xlsx';
import { db } from '../../db/db';
import type { Sale } from '../../db/types';
import { agingOf } from '../../db/customers';
import { has } from '../session';
import { businessDate, errorMessage, settings, toast } from '../state';
import { allProducts, catalogVersion, categoryOf, getProduct } from '../catalog';
import { useLive } from '../useLive';
import { downloadBytes, elementToPdf, elementToPng } from '../download';
import { auditLabel, CONTROL_ACTIONS } from '../auditLabels';
import { BarList, ChartCard, ColumnChart, SplitBar } from '../components/charts';
import { DateInput } from '../components/pickers';
import { Empty, Money, Num, Spinner } from '../components/ui';
import { AGE_CLASS, AGE_LABEL } from './CustomersScreen';
import { DiffBadge } from './ShiftScreen';

// ---------------------------------------------------------------- tables

type Kind = 'text' | 'money' | 'num' | 'qty' | 'pct';
interface Col {
  header: string;
  kind?: Kind;
  width?: number;
}
export interface TableSpec {
  name: string;
  columns: Col[];
  rows: Cell[][];
}

function cellView(v: Cell, kind: Kind = 'text'): ComponentChildren {
  if (v === null || v === undefined || v === '') return <span class="faint">—</span>;
  if (typeof v === 'number') {
    if (kind === 'money') return <Money value={v} />;
    if (kind === 'pct') return <Num>{Math.round(v * 100)}%</Num>;
    if (kind === 'qty') return <Num>{formatQty(v * 1000)}</Num>;
    return <Num>{formatNumber(v)}</Num>;
  }
  return v;
}

function DataTable({ spec, limit = 300 }: { spec: TableSpec; limit?: number }) {
  const [max, setMax] = useState(limit);
  if (spec.rows.length === 0) return <Empty title="هیچ داتایەک نییە" />;
  return (
    <>
      <table class="table">
        <thead>
          <tr>
            {spec.columns.map((c) => (
              <th key={c.header} class={c.kind && c.kind !== 'text' ? 'end' : ''}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.rows.slice(0, max).map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j} class={spec.columns[j].kind && spec.columns[j].kind !== 'text' ? 'end' : ''}>
                  {cellView(v, spec.columns[j].kind)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {spec.rows.length > max && (
        <div style={{ padding: 10, textAlign: 'center' }}>
          <button class="btn soft sm" onClick={() => setMax((m) => m + 500)}>
            پیشاندانی زیاتر ({formatNumber(spec.rows.length - max)})
          </button>
        </div>
      )}
    </>
  );
}

function toSheets(specs: TableSpec[]) {
  return specs.map((s) => ({
    name: s.name,
    columns: s.columns.map((c) => ({ header: c.header, width: c.width ?? (c.kind === 'text' || !c.kind ? 26 : 16), money: c.kind === 'money' })),
    rows: s.rows.map((r) => r.map((v, j) => (s.columns[j].kind === 'pct' && typeof v === 'number' ? Math.round(v * 1000) / 10 : v))),
  }));
}

// ---------------------------------------------------------------- range

interface Range {
  from: string;
  to: string;
}

function presets(today: string): { id: string; label: string; range: Range }[] {
  const monthStart = today.slice(0, 8) + '01';
  const prevMonthEnd = addDays(monthStart, -1);
  const prevMonthStart = prevMonthEnd.slice(0, 8) + '01';
  return [
    { id: 'today', label: 'ئەمڕۆ', range: { from: today, to: today } },
    { id: 'yesterday', label: 'دوێنێ', range: { from: addDays(today, -1), to: addDays(today, -1) } },
    { id: '7', label: '7 ڕۆژ', range: { from: addDays(today, -6), to: today } },
    { id: '30', label: '30 ڕۆژ', range: { from: addDays(today, -29), to: today } },
    { id: 'month', label: 'ئەم مانگە', range: { from: monthStart, to: today } },
    { id: 'prev', label: 'مانگی پێشوو', range: { from: prevMonthStart, to: prevMonthEnd } },
  ];
}

type Tab = 'sales' | 'products' | 'stock' | 'debts' | 'controls' | 'shifts';

const TABS: { id: Tab; label: string; icon: typeof Package; ranged: boolean }[] = [
  { id: 'sales', label: 'فرۆشتن', icon: ChartColumn, ranged: true },
  { id: 'products', label: 'کاڵاکان', icon: Package, ranged: true },
  { id: 'stock', label: 'کۆگا و لیستی کڕین', icon: Boxes, ranged: false },
  { id: 'debts', label: 'قەرز', icon: HandCoins, ranged: true },
  { id: 'controls', label: 'چاودێری', icon: ShieldAlert, ranged: true },
  { id: 'shifts', label: 'شەفتەکان', icon: Wallet, ranged: true },
];

export function ReportsScreen() {
  const today = businessDate.value;
  const [tab, setTab] = useState<Tab>('sales');
  const [preset, setPreset] = useState('today');
  const [range, setRange] = useState<Range>({ from: today, to: today });
  const [busy, setBusy] = useState<'xlsx' | 'png' | 'pdf' | null>(null);
  const exportRef = useRef<() => TableSpec[]>(() => []);
  const contentRef = useRef<HTMLDivElement>(null);
  const current = TABS.find((t) => t.id === tab)!;

  function pick(id: string) {
    const p = presets(today).find((x) => x.id === id);
    setPreset(id);
    if (p) setRange(p.range);
  }

  const rangeLabel = range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} - ${formatDate(range.to)}`;
  const fileBase = `MRMarket-${tab}-${range.from}${range.to !== range.from ? '_' + range.to : ''}`;

  async function exportAs(kind: 'xlsx' | 'png' | 'pdf') {
    setBusy(kind);
    try {
      if (kind === 'xlsx') {
        const specs = exportRef.current();
        if (specs.length === 0) return toast('هیچ داتایەک نییە', 'info');
        downloadBytes(buildXlsx(toSheets(specs)), `${fileBase}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      } else if (contentRef.current) {
        if (kind === 'png') await elementToPng(contentRef.current, `${fileBase}.png`);
        else await elementToPdf(contentRef.current, `${fileBase}.pdf`);
      }
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div class="page">
      <div class="tabs">
        {TABS.map((t) => (
          <button key={t.id} class={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <t.icon size={18} /> {t.label}
          </button>
        ))}
      </div>
      <div class="page-head">
        {current.ranged ? (
          <>
            <div class="row wrap" style={{ gap: 6 }}>
              {presets(today).map((p) => (
                <button key={p.id} class={`btn sm ${preset === p.id ? 'blue' : 'soft'}`} onClick={() => pick(p.id)}>
                  {p.label}
                </button>
              ))}
            </div>
            <div class="row range-custom">
              <DateInput value={range.from} max={range.to} title="لە ڕێکەوتی" onChange={(v) => v && (setPreset('custom'), setRange((r) => ({ ...r, from: v })))} />
              <span class="muted">بۆ</span>
              <DateInput value={range.to} min={range.from} max={today} title="بۆ ڕێکەوتی" onChange={(v) => v && (setPreset('custom'), setRange((r) => ({ ...r, to: v })))} />
            </div>
          </>
        ) : (
          <span class="muted">بەپێی دۆخی ئێستای کۆگا و فرۆشتنی ڕۆژانی ڕابردوو</span>
        )}
        <div class="grow" />
        <button class="btn soft sm" disabled={!!busy} onClick={() => void exportAs('xlsx')}>
          {busy === 'xlsx' ? <Spinner size={16} /> : <Download size={16} />} Excel
        </button>
        <button class="btn soft sm" disabled={!!busy} onClick={() => void exportAs('png')}>
          {busy === 'png' ? <Spinner size={16} /> : <ImageDown size={16} />} وێنە
        </button>
        <button class="btn soft sm" disabled={!!busy} onClick={() => void exportAs('pdf')}>
          {busy === 'pdf' ? <Spinner size={16} /> : <FileDown size={16} />} PDF
        </button>
      </div>
      <div ref={contentRef} class="report-body">
        <div class="report-title">
          <b>{settings.value.market.name}</b> · {current.label}
          {current.ranged && (
            <>
              {' '}
              · <Num>{rangeLabel}</Num>
            </>
          )}
        </div>
        {tab === 'sales' && <SalesReport range={range} exportRef={exportRef} />}
        {tab === 'products' && <ProductsReport range={range} exportRef={exportRef} />}
        {tab === 'stock' && <StockReport exportRef={exportRef} />}
        {tab === 'debts' && <DebtsReport range={range} exportRef={exportRef} />}
        {tab === 'controls' && <ControlsReport range={range} exportRef={exportRef} />}
        {tab === 'shifts' && <ShiftsReport range={range} exportRef={exportRef} />}
      </div>
    </div>
  );
}

type ExportRef = { current: () => TableSpec[] };

/** Sales and returns of a range, plus the sales the returns refer to. */
function useRangeData(range: Range) {
  return useLive(async () => {
    const sales = await db.sales.where('businessDate').between(range.from, range.to, true, true).toArray();
    const returns = await db.returns.where('businessDate').between(range.from, range.to, true, true).toArray();
    const ids = new Set(sales.map((s) => s.id));
    const missing = [...new Set(returns.map((r) => r.saleId).filter((id) => !ids.has(id)))];
    const extra = (missing.length ? await db.sales.bulkGet(missing) : []).filter((s): s is Sale => !!s);
    const saleById = new Map([...sales, ...extra].map((s) => [s.id, s]));
    return { sales, returns, saleById };
  }, [range.from, range.to]);
}

function Tiles({ items }: { items: { label: string; value: ComponentChildren; hint?: string; tone?: 'bad' }[] }) {
  return (
    <div class="report-tiles">
      {items.map((t) => (
        <div key={t.label} class="card stat">
          <span class="label">{t.label}</span>
          <span class={`value ${t.tone === 'bad' ? 'danger-text' : ''}`} style={{ fontSize: 21 }}>
            {t.value}
          </span>
          {t.hint && <span class="hint">{t.hint}</span>}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- sales

function SalesReport({ range, exportRef }: { range: Range; exportRef: ExportRef }) {
  const data = useRangeData(range);
  const canCost = has('viewCost');
  catalogVersion.value;
  const view = useMemo(() => {
    if (!data) return null;
    const { sales, returns, saleById } = data;
    const sum = summarize(sales, returns, saleById);
    const days: string[] = [];
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.push(d);
    const dayRows = days.map((d) => {
      const s = summarize(
        sales.filter((x) => x.businessDate === d),
        returns.filter((x) => x.businessDate === d),
        saleById,
      );
      return { d, s };
    });
    const byUser = new Map<string, { name: string; count: number; net: number }>();
    for (const s of sales) {
      const u = byUser.get(s.userId) ?? { name: s.userName, count: 0, net: 0 };
      u.count += 1;
      u.net += s.total;
      byUser.set(s.userId, u);
    }
    for (const r of returns) {
      const u = byUser.get(saleById.get(r.saleId)?.userId ?? r.userId);
      if (u) u.net -= r.total;
    }
    const stats = productStats(sales, returns, saleById);
    const byCat = new Map<string, { name: string; revenue: number; profit: number }>();
    for (const p of stats) {
      const prod = p.productId.startsWith('open:') ? undefined : getProduct(p.productId);
      const cat = prod ? categoryOf(prod.categoryId) : undefined;
      const key = cat?.id ?? (p.productId.startsWith('open:') ? 'open' : 'none');
      const name = cat?.name ?? (key === 'open' ? 'کاڵای گشتی' : 'بێ پۆل');
      const c = byCat.get(key) ?? { name, revenue: 0, profit: 0 };
      c.revenue += p.revenue;
      c.profit += p.profit;
      byCat.set(key, c);
    }
    return {
      sum,
      dayRows,
      hours: hourly(sales),
      users: [...byUser.entries()].sort((a, b) => b[1].net - a[1].net),
      cats: [...byCat.entries()].sort((a, b) => b[1].revenue - a[1].revenue),
    };
  }, [data, range.from, range.to, catalogVersion.value]);

  if (!view) return null;
  const { sum } = view;
  const multiDay = view.dayRows.length > 1;

  const dayTable: TableSpec = {
    name: 'بەپێی ڕۆژ',
    columns: [
      { header: 'بەروار', width: 14 },
      { header: 'ڕۆژ', width: 12 },
      { header: 'وەسڵ', kind: 'num' },
      { header: 'فرۆشتن', kind: 'money' },
      { header: 'گەڕاوە', kind: 'money' },
      { header: 'سافی', kind: 'money' },
      { header: 'کاش', kind: 'money' },
      { header: 'قەرز', kind: 'money' },
      ...(canCost ? [{ header: 'قازانج', kind: 'money' as Kind }] : []),
    ],
    rows: view.dayRows.map(({ d, s }) => [formatDate(d), WEEKDAY_NAMES[weekdayOf(d)], s.count, s.gross, s.returns, s.net, s.cash, s.credit, ...(canCost ? [s.profit] : [])]),
  };
  const userTable: TableSpec = {
    name: 'بەپێی کاشێر',
    columns: [{ header: 'کاشێر' }, { header: 'وەسڵ', kind: 'num' }, { header: 'سافی', kind: 'money' }],
    rows: view.users.map(([, u]) => [u.name, u.count, u.net]),
  };
  const catTable: TableSpec = {
    name: 'بەپێی پۆل',
    columns: [{ header: 'پۆل' }, { header: 'فرۆشتن', kind: 'money' }, ...(canCost ? [{ header: 'قازانج', kind: 'money' as Kind }] : [])],
    rows: view.cats.map(([, c]) => [c.name, c.revenue, ...(canCost ? [c.profit] : [])]),
  };
  const hourTable: TableSpec = {
    name: 'بەپێی کاتژمێر',
    columns: [{ header: 'کات' }, { header: 'فرۆشتن', kind: 'money' }],
    rows: view.hours.map((v, h) => [formatMinutes12(h * 60), v] as Cell[]).filter((r) => (r[1] as number) > 0),
  };
  exportRef.current = () => [dayTable, hourTable, userTable, catTable];

  return (
    <div class="col" style={{ gap: 14 }}>
      <Tiles
        items={[
          { label: 'فرۆشتنی سافی', value: <Money value={sum.net} /> },
          { label: 'ژمارەی وەسڵ', value: <Num>{formatNumber(sum.count)}</Num> },
          { label: 'تێکڕای وەسڵ', value: <Money value={sum.avgBasket} /> },
          ...(canCost
            ? [
                {
                  label: 'قازانج',
                  value: <Money value={sum.profit} />,
                  hint: sum.knownRevenue > 0 ? `ڕێژەی قازانج ${Math.round((sum.profit / sum.knownRevenue) * 100)}%${sum.costCoverage < 0.95 ? ` · ${Math.round(sum.costCoverage * 100)}%ی فرۆشتن نرخی کڕینی هەیە` : ''}` : undefined,
                },
              ]
            : []),
          { label: 'گەڕاندنەوە', value: <Money value={sum.returns} />, tone: sum.returns > 0 ? 'bad' : undefined },
          { label: 'داشکاندن', value: <Money value={sum.discount} /> },
        ]}
      />
      <div class="dash-grid">
        <ChartCard
          title={multiDay ? 'فرۆشتنی سافی بەپێی ڕۆژ' : 'فرۆشتن بەپێی کاتژمێر'}
          chart={
            multiDay ? (
              <ColumnChart
                ariaLabel="فرۆشتنی سافی بەپێی ڕۆژ"
                labels={view.dayRows.map(({ d }) => d.slice(8) + '/' + d.slice(5, 7))}
                series={[{ name: 'سافی', tone: 'primary', values: view.dayRows.map(({ s }) => s.net) }]}
              />
            ) : (
              <ColumnChart
                ariaLabel="فرۆشتن بەپێی کاتژمێر"
                labels={view.hours.map((_, h) => formatMinutes12(h * 60).replace(':00', ''))}
                series={[{ name: 'فرۆشتن', tone: 'primary', values: view.hours }]}
              />
            )
          }
          table={<DataTable spec={multiDay ? dayTable : hourTable} />}
        />
        <div class="card">
          <div class="card-head">
            <Wallet size={18} /> <span class="grow">کاش و قەرز</span>
          </div>
          <div class="card-body">
            <SplitBar
              parts={[
                { name: 'کاش', value: sum.cash, tone: 'primary' },
                { name: 'قەرز', value: sum.credit, tone: 'accent' },
              ]}
            />
          </div>
        </div>
      </div>
      <div class="grid-2">
        <ChartCard title="بەپێی کاشێر" chart={<BarList rows={view.users.map(([id, u]) => ({ key: id, label: u.name, hint: `${formatNumber(u.count)} وەسڵ`, value: u.net }))} />} table={<DataTable spec={userTable} />} />
        <ChartCard title="بەپێی پۆل" chart={<BarList rows={view.cats.map(([id, c]) => ({ key: id, label: c.name, value: c.revenue }))} />} table={<DataTable spec={catTable} />} />
      </div>
      {multiDay && (
        <div class="card" style={{ overflow: 'hidden' }}>
          <div class="card-head">
            <span class="grow">وردەکاری ڕۆژانە</span>
          </div>
          <DataTable spec={dayTable} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- products

function ProductsReport({ range, exportRef }: { range: Range; exportRef: ExportRef }) {
  const data = useRangeData(range);
  const canCost = has('viewCost');
  const [sort, setSort] = useState<'revenue' | 'qty' | 'profit'>('revenue');
  const [q, setQ] = useState('');
  catalogVersion.value;
  const stats = useMemo(() => (data ? productStats(data.sales, data.returns, data.saleById) : []), [data]);
  const nq = normalizeForSearch(q);
  const list = stats
    .filter((p) => !nq || matchesQuery(normalizeForSearch(p.name), nq))
    .sort((a, b) => (sort === 'qty' ? b.qtyMilli - a.qtyMilli : sort === 'profit' ? b.profit - a.profit : b.revenue - a.revenue));

  const catName = (p: ProductStat) => {
    if (p.productId.startsWith('open:')) return 'کاڵای گشتی';
    const prod = getProduct(p.productId);
    return prod ? categoryOf(prod.categoryId)?.name ?? '' : '';
  };
  const spec: TableSpec = {
    name: 'کاڵاکان',
    columns: [
      { header: 'کاڵا', width: 34 },
      { header: 'پۆل', width: 16 },
      { header: 'بڕ', kind: 'qty' },
      { header: 'فرۆشتن', kind: 'money' },
      ...(canCost ? [{ header: 'قازانج', kind: 'money' as Kind }, { header: 'ڕێژە', kind: 'pct' as Kind }] : []),
    ],
    rows: list.map((p) => [
      p.name,
      catName(p),
      p.qtyMilli / 1000,
      p.revenue,
      ...(canCost ? [p.costKnown ? p.profit : null, p.costKnown && p.revenue > 0 ? p.profit / p.revenue : null] : []),
    ]),
  };
  exportRef.current = () => [spec];

  return (
    <div class="col" style={{ gap: 12 }}>
      <div class="row wrap">
        <input class="input" style={{ width: 300 }} placeholder="گەڕان بە ناوی کاڵا" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <span class="muted">ڕیزکردن:</span>
        {(
          [
            ['revenue', 'فرۆشتن'],
            ['qty', 'بڕ'],
            ...(canCost ? [['profit', 'قازانج']] : []),
          ] as ['revenue' | 'qty' | 'profit', string][]
        ).map(([id, label]) => (
          <button key={id} class={`btn sm ${sort === id ? 'blue' : 'soft'}`} onClick={() => setSort(id)}>
            {label}
          </button>
        ))}
        <span class="muted" style={{ marginInlineStart: 'auto' }}>
          <Num>{formatNumber(list.length)}</Num> کاڵا
        </span>
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        <DataTable spec={spec} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- stock

function StockReport({ exportRef }: { exportRef: ExportRef }) {
  const s = settings.value.stock;
  const today = businessDate.value;
  const canCost = has('viewCost');
  const lookback = Math.max(s.shoppingDays, s.deadDays);
  const sales = useLive(() => db.sales.where('businessDate').between(addDays(today, -lookback + 1), today, true, true).toArray(), [today, lookback]);
  catalogVersion.value;

  const view = useMemo(() => {
    if (!sales) return null;
    const shopFrom = addDays(today, -s.shoppingDays + 1);
    const deadFrom = addDays(today, -s.deadDays + 1);
    const soldShop = new Map<string, number>();
    const soldDead = new Set<string>();
    for (const sale of sales) {
      for (const l of sale.lines) {
        if (!l.productId) continue;
        const q = l.qtyMilli * (l.unit === 'kg' ? 1 : l.packSize);
        if (sale.businessDate >= shopFrom) soldShop.set(l.productId, (soldShop.get(l.productId) ?? 0) + q);
        if (sale.businessDate >= deadFrom) soldDead.add(l.productId);
      }
    }
    const products = allProducts().filter((p) => p.active);
    const tracked = products.filter((p) => p.stockTracked && p.stockMilli > 0);
    const value = tracked.reduce((a, p) => a + Math.round((p.stockMilli * p.cost) / 1000), 0);
    const retail = tracked.reduce((a, p) => a + Math.round((p.stockMilli * p.price) / 1000), 0);
    const noCost = tracked.filter((p) => p.cost <= 0).length;
    const shopping = products
      .map((p) => {
        const sold = soldShop.get(p.id) ?? 0;
        const order = suggestedOrder(sold, s.shoppingDays, s.shoppingDays, p.stockTracked ? p.stockMilli : 0);
        return { p, sold, order };
      })
      .filter((x) => x.order > 0 && x.sold > 0)
      .sort((a, b) => b.sold - a.sold);
    const dead = tracked.filter((p) => !soldDead.has(p.id) && p.createdAt < Date.now() - s.deadDays * 86_400_000).sort((a, b) => b.stockMilli * b.cost - a.stockMilli * a.cost);
    const low = products.filter((p) => p.stockTracked && (p.stockMilli <= 0 || (p.minStockMilli > 0 && p.stockMilli <= p.minStockMilli))).sort((a, b) => a.stockMilli - b.stockMilli);
    const expiring = products.filter((p) => p.expiry && daysBetween(today, p.expiry) <= s.expiryWarnDays).sort((a, b) => (a.expiry! < b.expiry! ? -1 : 1));
    return { value, retail, noCost, shopping, dead, low, expiring, trackedCount: tracked.length };
  }, [sales, catalogVersion.value, today, s.shoppingDays, s.deadDays, s.expiryWarnDays]);

  if (!view) return null;
  const unit = (u: string) => (u === 'kg' ? 'کیلۆ' : 'دانە');
  const shopSpec: TableSpec = {
    name: 'لیستی کڕین',
    columns: [{ header: 'کاڵا', width: 34 }, { header: 'یەکە', width: 8 }, { header: `فرۆشراو لە ${s.shoppingDays} ڕۆژدا`, kind: 'qty' }, { header: 'کۆگا', kind: 'qty' }, { header: 'پێشنیاری کڕین', kind: 'qty' }],
    rows: view.shopping.map(({ p, sold, order }) => [p.name, unit(p.unit), sold / 1000, p.stockTracked ? p.stockMilli / 1000 : null, order / 1000]),
  };
  const deadSpec: TableSpec = {
    name: 'کاڵای نەفرۆشراو',
    columns: [{ header: 'کاڵا', width: 34 }, { header: 'کۆگا', kind: 'qty' }, ...(canCost ? [{ header: 'بەهای کۆگا', kind: 'money' as Kind }] : [])],
    rows: view.dead.map((p) => [p.name, p.stockMilli / 1000, ...(canCost ? [Math.round((p.stockMilli * p.cost) / 1000)] : [])]),
  };
  const lowSpec: TableSpec = {
    name: 'کەم و تەواو بوو',
    columns: [{ header: 'کاڵا', width: 34 }, { header: 'کۆگا', kind: 'qty' }, { header: 'کەمترین ئاست', kind: 'qty' }],
    rows: view.low.map((p) => [p.name, p.stockMilli / 1000, p.minStockMilli ? p.minStockMilli / 1000 : null]),
  };
  const expSpec: TableSpec = {
    name: 'بەسەرچوون',
    columns: [{ header: 'کاڵا', width: 34 }, { header: 'بەروار', width: 14 }, { header: 'ڕۆژی ماوە', kind: 'num' }, { header: 'کۆگا', kind: 'qty' }],
    rows: view.expiring.map((p) => [p.name, formatDate(p.expiry!), daysBetween(today, p.expiry!), p.stockTracked ? p.stockMilli / 1000 : null]),
  };
  exportRef.current = () => [shopSpec, lowSpec, expSpec, deadSpec];

  return (
    <div class="col" style={{ gap: 14 }}>
      <Tiles
        items={[
          ...(canCost ? [{ label: 'بەهای کۆگا (نرخی کڕین)', value: <Money value={view.value} />, hint: view.noCost ? `${formatNumber(view.noCost)} کاڵا نرخی کڕینیان نییە` : undefined }] : []),
          { label: 'بەهای کۆگا (نرخی فرۆشتن)', value: <Money value={view.retail} /> },
          { label: 'کاڵای ژمێردراو', value: <Num>{formatNumber(view.trackedCount)}</Num> },
          { label: 'کەم یان تەواو بوو', value: <Num>{formatNumber(view.low.length)}</Num>, tone: view.low.length ? 'bad' : undefined },
        ]}
      />
      <Section icon={<ShoppingBasket size={18} />} title={`لیستی کڕین (تێکڕای فرۆشتنی ${s.shoppingDays} ڕۆژ × ${s.shoppingDays} ڕۆژ − کۆگا)`} spec={shopSpec} />
      <div class="grid-2" style={{ alignItems: 'start' }}>
        <Section icon={<ClipboardList size={18} />} title="کەم ماوە یان تەواو بووە" spec={lowSpec} />
        <Section icon={<ClipboardList size={18} />} title={`بەسەرچوون (${s.expiryWarnDays} ڕۆژ یان کەمتر)`} spec={expSpec} />
      </div>
      <Section icon={<Boxes size={18} />} title={`کاڵای نەفرۆشراو لە ${s.deadDays} ڕۆژدا`} spec={deadSpec} />
    </div>
  );
}

function Section({ icon, title, spec }: { icon: ComponentChildren; title: string; spec: TableSpec }) {
  return (
    <div class="card" style={{ overflow: 'hidden' }}>
      <div class="card-head">
        {icon} <span class="grow">{title}</span>
        <span class="badge">
          <Num>{formatNumber(spec.rows.length)}</Num>
        </span>
      </div>
      <DataTable spec={spec} limit={100} />
    </div>
  );
}

// ---------------------------------------------------------------- debts

function DebtsReport({ range, exportRef }: { range: Range; exportRef: ExportRef }) {
  const today = businessDate.value;
  const data = useLive(async () => ({ customers: await db.customers.toArray(), txs: await db.debtTx.toArray() }), []);
  const view = useMemo(() => {
    if (!data) return null;
    const byCustomer = new Map<string, typeof data.txs>();
    for (const t of data.txs) {
      const list = byCustomer.get(t.customerId);
      if (list) list.push(t);
      else byCustomer.set(t.customerId, [t]);
    }
    const rows = data.customers
      .filter((c) => c.balance > 0)
      .map((c) => ({ c, ag: agingOf(byCustomer.get(c.id) ?? [], today) }))
      .sort((a, b) => b.c.balance - a.c.balance);
    const buckets = { fresh: 0, warning: 0, old: 0 };
    for (const r of rows) if (r.ag.bucket !== 'none') buckets[r.ag.bucket] += r.c.balance;
    const inRange = data.txs.filter((t) => t.businessDate >= range.from && t.businessDate <= range.to);
    const sumType = (type: string) => inRange.filter((t) => t.type === type).reduce((a, t) => a + Math.abs(t.amount), 0);
    return { rows, buckets, sales: sumType('sale'), payments: sumType('payment'), writeoffs: sumType('writeoff'), returns: sumType('return'), opening: sumType('opening'), names: new Map(data.customers.map((c) => [c.id, c.name])), inRange };
  }, [data, today, range.from, range.to]);
  if (!view) return null;
  const total = view.rows.reduce((a, r) => a + r.c.balance, 0);
  const spec: TableSpec = {
    name: 'قەرزدارەکان',
    columns: [{ header: 'کڕیار', width: 28 }, { header: 'مۆبایل', width: 16 }, { header: 'قەرز', kind: 'money' }, { header: 'سنوور', kind: 'money' }, { header: 'کۆنترین قەرز', width: 14 }, { header: 'ڕۆژ', kind: 'num' }],
    rows: view.rows.map(({ c, ag }) => [c.name, c.phone, c.balance, c.limit || null, ag.oldestUnpaidDate ? formatDate(ag.oldestUnpaidDate) : '', ag.ageDays || null]),
  };
  const movesSpec: TableSpec = {
    name: 'جووڵەکان',
    columns: [{ header: 'کات', width: 20 }, { header: 'کڕیار', width: 24 }, { header: 'جۆر', width: 18 }, { header: 'بڕ', kind: 'money' }, { header: 'کەس', width: 16 }, { header: 'تێبینی', width: 24 }],
    rows: [...view.inRange].sort((a, b) => b.at - a.at).map((t) => [formatDateTime(t.at), view.names.get(t.customerId) ?? '', { sale: 'کڕین بە قەرز', payment: 'پارەدانەوە', return: 'گەڕاندنەوە', writeoff: 'بەخشین', opening: 'قەرزی پێشوو' }[t.type], t.amount, t.userName, t.note]),
  };
  exportRef.current = () => [spec, movesSpec];
  return (
    <div class="col" style={{ gap: 14 }}>
      <Tiles
        items={[
          { label: 'کۆی قەرزی ئێستا', value: <Money value={total} /> },
          { label: 'قەرزی نوێ لەم ماوەیەدا', value: <Money value={view.sales + view.opening} /> },
          { label: 'پارەی وەرگیراو', value: <Money value={view.payments} /> },
          { label: 'بەخشراو', value: <Money value={view.writeoffs} />, tone: view.writeoffs ? 'bad' : undefined },
        ]}
      />
      <div class="card">
        <div class="card-head">
          <span class="grow">تەمەنی قەرز</span>
        </div>
        <div class="card-body">
          <SplitBar
            parts={[
              { name: AGE_LABEL.fresh, value: view.buckets.fresh, tone: 'good' },
              { name: AGE_LABEL.warning, value: view.buckets.warning, tone: 'warn' },
              { name: AGE_LABEL.old, value: view.buckets.old, tone: 'bad' },
            ]}
          />
        </div>
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        <div class="card-head">
          <span class="grow">قەرزدارەکان</span>
        </div>
        {view.rows.length === 0 ? (
          <Empty title="هیچ قەرزێک نییە" />
        ) : (
          <table class="table">
            <thead>
              <tr>
                <th>کڕیار</th>
                <th>مۆبایل</th>
                <th class="end">قەرز</th>
                <th class="end">سنوور</th>
                <th>تەمەن</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map(({ c, ag }) => (
                <tr key={c.id}>
                  <td>
                    <b>{c.name}</b>
                  </td>
                  <td>
                    <Num>{c.phone || '—'}</Num>
                  </td>
                  <td class="end">
                    <b>
                      <Money value={c.balance} />
                    </b>
                  </td>
                  <td class="end">{c.limit ? <Money value={c.limit} /> : '—'}</td>
                  <td>
                    {ag.bucket !== 'none' && (
                      <span class={`badge ${AGE_CLASS[ag.bucket]}`}>
                        <Num>{formatNumber(ag.ageDays)}</Num> ڕۆژ
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        <div class="card-head">
          <span class="grow">جووڵەکانی قەرز لەم ماوەیەدا</span>
        </div>
        <DataTable spec={movesSpec} limit={150} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- controls

function ControlsReport({ range, exportRef }: { range: Range; exportRef: ExportRef }) {
  const schedule = settings.value.schedule;
  // Audit entries carry timestamps: take a day of margin each side, then filter by business date.
  const entries = useLive(async () => {
    const from = dateFromYmd(range.from).getTime() - 86_400_000;
    const to = dateFromYmd(range.to).getTime() + 2 * 86_400_000;
    return db.audit.where('at').between(from, to).toArray();
  }, [range.from, range.to]);
  const list = useMemo(() => {
    if (!entries) return [];
    return entries
      .filter((e) => CONTROL_ACTIONS.includes(e.action))
      .filter((e) => {
        const d = businessDateOfTs(e.at, schedule);
        return d >= range.from && d <= range.to;
      })
      .sort((a, b) => b.at - a.at);
  }, [entries, range.from, range.to, schedule]);
  const counts = new Map<string, number>();
  for (const e of list) counts.set(e.action, (counts.get(e.action) ?? 0) + 1);
  const spec: TableSpec = {
    name: 'چاودێری',
    columns: [{ header: 'کات', width: 20 }, { header: 'کەس', width: 16 }, { header: 'جۆر', width: 24 }, { header: 'وردەکاری', width: 50 }],
    rows: list.map((e) => [formatDateTime(e.at), e.userName, auditLabel(e.action), e.summary]),
  };
  exportRef.current = () => [spec];
  return (
    <div class="col" style={{ gap: 14 }}>
      <div class="report-tiles">
        {['line_removed', 'cart_cleared', 'discount', 'price_override', 'open_price', 'return', 'approval', 'debt_writeoff'].map((a) => (
          <div key={a} class="card stat">
            <span class="label">{auditLabel(a)}</span>
            <span class="value" style={{ fontSize: 21 }}>
              <Num>{formatNumber(counts.get(a) ?? 0)}</Num>
            </span>
          </div>
        ))}
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        <DataTable spec={spec} limit={200} />
      </div>
    </div>
  );
}


// ---------------------------------------------------------------- shifts

function ShiftsReport({ range, exportRef }: { range: Range; exportRef: ExportRef }) {
  const shifts = useLive(() => db.shifts.where('businessDate').between(range.from, range.to, true, true).toArray(), [range.from, range.to]);
  if (!shifts) return null;
  const sorted = [...shifts].sort((a, b) => b.number - a.number);
  const short = sorted.reduce((a, s) => a + Math.min(0, s.difference ?? 0), 0);
  const over = sorted.reduce((a, s) => a + Math.max(0, s.difference ?? 0), 0);
  const spec: TableSpec = {
    name: 'شەفتەکان',
    columns: [
      { header: 'شەفت', kind: 'num' },
      { header: 'ڕۆژی کار', width: 14 },
      { header: 'کرایەوە', width: 22 },
      { header: 'داخرا', width: 22 },
      { header: 'فرۆشتن', kind: 'money' },
      { header: 'دەبێت هەبێت', kind: 'money' },
      { header: 'ژمێردراو', kind: 'money' },
      { header: 'جیاوازی', kind: 'money' },
      { header: 'تێبینی', width: 24 },
    ],
    rows: sorted.map((s) => [
      s.number,
      formatDate(s.businessDate),
      `${s.openedByName} ${formatDateTime(s.openedAt)}`,
      s.closedAt ? `${s.closedByName} ${formatDateTime(s.closedAt)}` : 'کراوەیە',
      s.totals?.salesTotal ?? null,
      s.expectedCash,
      s.countedCash,
      s.difference,
      s.note,
    ]),
  };
  exportRef.current = () => [spec];
  return (
    <div class="col" style={{ gap: 14 }}>
      <Tiles
        items={[
          { label: 'ژمارەی شەفت', value: <Num>{formatNumber(sorted.length)}</Num> },
          { label: 'کۆی کەمی', value: <Money value={-short} />, tone: short < 0 ? 'bad' : undefined },
          { label: 'کۆی زیادە', value: <Money value={over} /> },
        ]}
      />
      <div class="card" style={{ overflow: 'hidden' }}>
        {sorted.length === 0 ? (
          <Empty title="هیچ شەفتێک نییە" />
        ) : (
          <table class="table">
            <thead>
              <tr>
                <th>شەفت</th>
                <th>ڕۆژی کار</th>
                <th>کرایەوە</th>
                <th>داخرا</th>
                <th class="end">فرۆشتن</th>
                <th class="end">ژمێردراو</th>
                <th class="end">جیاوازی</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Num>#{s.number}</Num>
                  </td>
                  <td>
                    <Num>{formatDate(s.businessDate)}</Num>
                  </td>
                  <td>{s.openedByName}</td>
                  <td>{s.closedByName ?? <span class="badge green">کراوەیە</span>}</td>
                  <td class="end">
                    <Money value={s.totals?.salesTotal ?? 0} />
                  </td>
                  <td class="end">{s.countedCash !== null ? <Money value={s.countedCash} /> : '—'}</td>
                  <td class="end">{s.difference !== null ? <DiffBadge value={s.difference} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
