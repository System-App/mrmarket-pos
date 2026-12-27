import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  Boxes,
  ClipboardList,
  Pencil,
  Download,
  PackageCheck,
  PackagePlus,
  PackageX,
  Printer,
  ScanBarcode,
  Search,
  Trash2,
  Truck,
  ListChecks,
} from 'lucide-preact';
import { daysBetween, formatDate, formatDateTime, ymdOf } from '../../core/dates';
import { formatNumber, formatQty, parseQtyToMilli } from '../../core/money';
import { matchesQuery, normalizeForSearch } from '../../core/text';
import { db } from '../../db/db';
import type { Product, ReceiptLine, StockCount } from '../../db/types';
import { applyCount, cancelCount, receiveStock, recordDamage, removeCountLine, setCountLine, setStock, startCount } from '../../db/stock';
import { scanner } from '../../services/scanner';
import { sounds } from '../../services/sound';
import { barcodeSvg, printHtml } from '../../services/print';
import { buildXlsx } from '../../core/xlsx';
import { actor, has, requestApproval } from '../session';
import { settings, toast, errorMessage, confirmAction, isManager, businessDate } from '../state';
import { allProducts, barcodesOf, catalogVersion, categories, categoryOf, lookupBarcode, refreshProducts } from '../catalog';
import { navigate, queryParam, route } from '../router';
import { Dialog, Empty, Field, Money, MoneyInput, Num, NumPad, Qty, applyPadKey } from '../components/ui';
import { ProductBadge } from '../components/ProductBadge';
import { ProductEditor } from './ProductEditor';
import { downloadBytes } from '../download';
import { DateInput } from '../components/pickers';

const TABS = [
  { path: '/products', label: 'هەموو کاڵاکان', icon: ClipboardList },
  { path: '/products/entry', label: 'داخڵکردنی خێرا', icon: ScanBarcode, perm: 'addProduct' as const },
  { path: '/products/receive', label: 'وەرگرتنی کاڵا', icon: Truck, perm: 'receiveStock' as const },
  { path: '/products/count', label: 'ژماردنی کۆگا', icon: ListChecks, perm: 'receiveStock' as const },
  { path: '/products/labels', label: 'دەفتەری بارکۆد', icon: Printer },
];

export function ProductsScreen() {
  const path = route.value;
  const tab = TABS.find((t) => t.path === path) ?? TABS[0];
  return (
    <div class="page">
      <div class="tabs">
        {TABS.filter((t) => !t.perm || has(t.perm)).map((t) => (
          <button key={t.path} class={tab.path === t.path ? 'active' : ''} onClick={() => navigate(t.path)}>
            <t.icon size={18} /> {t.label}
          </button>
        ))}
      </div>
      {tab.path === '/products' && <ProductList />}
      {tab.path === '/products/entry' && <EntryMode />}
      {tab.path === '/products/receive' && <ReceiveStock />}
      {tab.path === '/products/count' && <StockCountView />}
      {tab.path === '/products/labels' && <LabelSheet />}
    </div>
  );
}

type Filter = 'all' | 'uncounted' | 'low' | 'out' | 'nobarcode' | 'expiring' | 'inactive' | 'quick';

export function stockClass(p: Product): string {
  if (!p.stockTracked) return '';
  if (p.stockMilli <= 0) return 'red';
  if (p.minStockMilli > 0 && p.stockMilli <= p.minStockMilli) return 'yellow';
  return 'green';
}

function ProductList() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('');
  const [filter, setFilter] = useState<Filter>(() => {
    const f = queryParam('filter') as Filter | null;
    return f && ['all', 'uncounted', 'low', 'out', 'nobarcode', 'expiring', 'inactive', 'quick'].includes(f) ? f : 'all';
  });
  const [limit, setLimit] = useState(150);
  const [edit, setEdit] = useState<Product | 'new' | null>(null);
  const [damage, setDamage] = useState<Product | null>(null);
  const [count, setCount] = useState<Product | null>(null);
  const version = catalogVersion.value;
  const today = businessDate.value;
  const warnDays = settings.value.stock.expiryWarnDays;

  const list = useMemo(() => {
    const nq = normalizeForSearch(q);
    const digits = /^\d{3,}$/.test(nq);
    return allProducts()
      .filter((p) => {
        if (filter === 'inactive' ? p.active : !p.active) return false;
        if (cat && p.categoryId !== cat) return false;
        if (filter === 'uncounted' && p.stockTracked) return false;
        if (filter === 'low' && !(p.stockTracked && p.minStockMilli > 0 && p.stockMilli <= p.minStockMilli && p.stockMilli > 0)) return false;
        if (filter === 'out' && !(p.stockTracked && p.stockMilli <= 0)) return false;
        if (filter === 'nobarcode' && barcodesOf(p.id).length > 0) return false;
        if (filter === 'quick' && !p.quick) return false;
        if (filter === 'expiring' && !(p.expiry && daysBetween(today, p.expiry) <= warnDays)) return false;
        if (!nq) return true;
        return matchesQuery(p.nameNorm, nq) || (digits && barcodesOf(p.id).some((b) => b.code.includes(nq)));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [q, cat, filter, version, today]);

  useEffect(() => scanner.push((code) => {
    const hit = lookupBarcode(code);
    if (hit) {
      sounds.beep();
      if (has('editProduct')) setEdit(hit.product);
      else setQ(code);
    } else {
      sounds.error();
      toast('ئەم بارکۆدە نەناسراوە', 'error');
    }
    return true;
  }));

  async function exportExcel() {
    const canCost = has('viewCost');
    const bytes = buildXlsx([
      {
        name: 'کاڵاکان',
        columns: [
          { header: 'ناو', width: 34 },
          { header: 'پۆل', width: 18 },
          { header: 'بارکۆد', width: 18 },
          { header: 'یەکە', width: 8 },
          { header: 'نرخ', money: true },
          ...(canCost ? [{ header: 'نرخی کڕین', money: true }] : []),
          { header: 'کۆگا' },
          { header: 'بەسەرچوون' },
        ],
        rows: list.map((p) => [
          p.name,
          categoryOf(p.categoryId)?.name ?? '',
          barcodesOf(p.id).map((b) => b.code).join(' '),
          p.unit === 'kg' ? 'کیلۆ' : 'دانە',
          p.price,
          ...(canCost ? [p.cost] : []),
          p.stockMilli / 1000,
          p.expiry ? formatDate(p.expiry) : '',
        ]),
      },
    ]);
    downloadBytes(bytes, `MRMarket-products-${ymdOf(new Date())}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  // Products sold without a count yet (most often learned at the till in a hurry).
  const uncounted = useMemo(() => allProducts().filter((p) => p.active && !p.stockTracked).length, [version]);
  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: 'هەموو' },
    ...(uncounted > 0 || filter === 'uncounted' ? [{ id: 'uncounted' as const, label: `نەژمێردراو (${formatNumber(uncounted)})` }] : []),
    { id: 'low', label: 'کەم ماوە' },
    { id: 'out', label: 'تەواو بووە' },
    { id: 'expiring', label: 'نزیک لە بەسەرچوون' },
    { id: 'nobarcode', label: 'بێ بارکۆد' },
    { id: 'quick', label: 'دوگمەی خێرا' },
    { id: 'inactive', label: 'ڕاگیراو' },
  ];

  return (
    <>
      <div class="page-head">
        <div class="input-wrap" style={{ width: 360 }}>
          <Search size={18} />
          <input class="input" placeholder="گەڕان بە ناو یان بارکۆد، یان سکان بکە" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        </div>
        <select class="select" style={{ width: 200 }} value={cat} onChange={(e) => setCat((e.target as HTMLSelectElement).value)}>
          <option value="">هەموو پۆلەکان</option>
          {categories.value.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div class="grow" />
        <button class="btn soft" onClick={() => void exportExcel()}>
          <Download size={18} /> Excel
        </button>
        {has('addProduct') && (
          <button class="btn primary" onClick={() => setEdit('new')}>
            <PackagePlus size={18} /> کاڵای نوێ
          </button>
        )}
      </div>
      <div class="row wrap" style={{ marginBottom: 12 }}>
        {chips.map((c) => (
          <button key={c.id} class={`btn sm ${filter === c.id ? 'blue' : 'soft'}`} onClick={() => setFilter(c.id)}>
            {c.label}
          </button>
        ))}
        <span class="muted" style={{ marginInlineStart: 'auto' }}>
          <Num>{formatNumber(list.length)}</Num> کاڵا
        </span>
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        {list.length === 0 ? (
          <Empty icon={<PackageX size={48} />} title="هیچ کاڵایەک نییە" text={allProducts().length === 0 ? 'کاڵاکان بە «داخڵکردنی خێرا» یان لە کاتی فرۆشتندا زیاد بکە' : undefined} />
        ) : (
          <table class="table">
            <thead>
              <tr>
                <th>کاڵا</th>
                <th>بارکۆد</th>
                <th class="end">نرخ</th>
                {has('viewCost') && <th class="end">نرخی کڕین</th>}
                <th class="end">کۆگا</th>
                <th>بەسەرچوون</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.slice(0, limit).map((p) => {
                const codes = barcodesOf(p.id);
                const left = p.expiry ? daysBetween(today, p.expiry) : null;
                return (
                  <tr key={p.id} class="clickable" onClick={() => has('editProduct') && setEdit(p)}>
                    <td>
                      <div class="row">
                        <ProductBadge product={p} size={36} />
                        <div>
                          <div style={{ fontWeight: 700 }}>{p.name}</div>
                          <div class="hint">
                            {categoryOf(p.categoryId)?.name ?? '—'}
                            {p.quick && <span class="badge box" style={{ marginInlineStart: 6, height: 20 }}>دوگمەی خێرا</span>}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {codes.length ? <bdi class="num">{codes[0].code}</bdi> : <span class="badge">بێ بارکۆد</span>}
                      {codes.length > 1 && <span class="badge" style={{ marginInlineStart: 6 }}>+{codes.length - 1}</span>}
                    </td>
                    <td class="end">
                      <Money value={p.price} />
                    </td>
                    {has('viewCost') && <td class="end">{p.cost ? <Money value={p.cost} /> : '—'}</td>}
                    <td class="end" onClick={(e) => has('receiveStock') && (e.stopPropagation(), setCount(p))}>
                      {has('receiveStock') ? (
                        <button class={`stock-btn ${p.stockTracked ? stockClass(p) : 'uncounted'}`} title="دانانی ژمارەی ئێستای کۆگا">
                          {p.stockTracked ? <Qty milli={p.stockMilli} unit={p.unit} /> : 'نەژمێردراو'}
                          <Pencil size={13} />
                        </button>
                      ) : p.stockTracked ? (
                        <span class={`badge ${stockClass(p)}`}>
                          <Qty milli={p.stockMilli} unit={p.unit} />
                        </span>
                      ) : (
                        <span class="badge" title="کۆگای ئەم کاڵایە هێشتا تۆمار نەکراوە">نەژمێردراو</span>
                      )}
                    </td>
                    <td>
                      {p.expiry ? (
                        <span class={`badge ${left !== null && left < 0 ? 'red' : left !== null && left <= settings.value.stock.expiryWarnDays ? 'yellow' : ''}`}>
                          <Num>{formatDate(p.expiry)}</Num>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {has('receiveStock') && (
                        <button class="btn sm ghost" title="تێکچوو / بەسەرچوو" onClick={() => setDamage(p)}>
                          <Trash2 size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {list.length > limit && (
          <div style={{ padding: 12, textAlign: 'center' }}>
            <button class="btn soft" onClick={() => setLimit((l) => l + 300)}>
              پیشاندانی زیاتر
            </button>
          </div>
        )}
      </div>
      {edit && <ProductEditor product={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {damage && <DamageDialog product={damage} onClose={() => setDamage(null)} />}
      {count && <StockDialog product={count} onClose={() => setCount(null)} />}
    </>
  );
}

/** Sets what is on the shelf now. On-screen keys, so the touch keyboard is not needed. */
export function StockDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const kg = product.unit === 'kg';
  const unitWord = kg ? 'کیلۆ' : 'دانە';
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    const m = parseQtyToMilli(qty);
    if (m === null || m < 0) return toast('ژمارەکە بنووسە', 'error');
    if (!kg && m % 1000 !== 0) return toast('ژمارەی دانە دەبێت ژمارەی تەواو بێت', 'error');
    setBusy(true);
    try {
      // Like a stock count: someone other than the manager needs the manager's PIN.
      if (!isManager.value) await requestApproval('stock_set', `دانانی کۆگای «${product.name}»`);
      const saved = await setStock(product.id, m, actor());
      await refreshProducts([product.id]);
      sounds.success();
      toast(`کۆگای «${saved.name}»: ${formatQty(m)} ${unitWord}`, 'success');
      onClose();
    } catch (e) {
      if ((e as Error).message === 'cancelled') return;
      sounds.error();
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={`کۆگای «${product.name}»`}
      icon={<Boxes size={22} color="var(--blue)" />}
      size="narrow"
      onClose={onClose}
      footer={
        <>
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
          <button class="btn primary grow" disabled={busy || !qty.trim()} onClick={() => void save()}>
            پاشەکەوت <span class="kbd">Enter</span>
          </button>
        </>
      }
    >
      <div class="col stock-dialog" style={{ gap: 12 }}>
        <div class="row">
          <ProductBadge product={product} size={44} />
          <div class="grow">
            <div style={{ fontWeight: 700 }}>{product.name}</div>
            <div class="hint">
              {product.stockTracked ? (
                <>
                  لە سیستەمدا: <bdi class="num">{formatQty(product.stockMilli)}</bdi> {unitWord}
                </>
              ) : (
                <span class="warning-text">هێشتا نەژمێردراوە</span>
              )}
            </div>
          </div>
        </div>
        <Field label={`چەند ${unitWord} ئێستا لە مارکێتدا هەیە؟`} hint="فرۆشتنەکانی دواتر خۆیان لێی کەم دەکەنەوە.">
          <input
            class="input lg num"
            dir="ltr"
            inputMode="decimal"
            value={qty}
            placeholder="0"
            data-autofocus
            onInput={(e) => setQty((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void save();
              }
            }}
          />
        </Field>
        <NumPad decimal={kg} extra="00" onKey={(k) => setQty((v) => applyPadKey(v, k, 7))} />
      </div>
    </Dialog>
  );
}

function DamageDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  async function save() {
    const m = parseQtyToMilli(qty);
    if (!m) return toast('بڕ هەڵەیە', 'error');
    try {
      await recordDamage(product.id, m, note, actor());
      await refreshProducts([product.id]);
      toast('لە کۆگا دەرکرا', 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }
  return (
    <Dialog title={`تێکچوو یان بەسەرچوو: ${product.name}`} size="narrow" onClose={onClose} footer={<button class="btn danger block" onClick={() => void save()}>دەرکردن لە کۆگا</button>}>
      <div class="col" style={{ gap: 12 }}>
        <Field label={product.unit === 'kg' ? 'کێش (کیلۆ)' : 'ژمارە'}>
          <input class="input lg num" dir="ltr" value={qty} onInput={(e) => setQty((e.target as HTMLInputElement).value)} data-autofocus />
        </Field>
        <Field label="تێبینی">
          <input class="input" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="بۆ نموونە: بەسەرچوو، شکاو" />
        </Field>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Entry mode

function EntryMode() {
  const [edit, setEdit] = useState<{ product?: Product; code?: string } | null>(null);
  const [added, setAdded] = useState<Product[]>([]);
  useEffect(() =>
    scanner.push((code) => {
      if (edit) return false;
      const hit = lookupBarcode(code);
      sounds.beep();
      setEdit(hit ? { product: hit.product } : { code });
      return true;
    }),
  );
  return (
    <div class="grid-2" style={{ alignItems: 'start' }}>
      <div class="card card-pad" style={{ textAlign: 'center', padding: 40 }}>
        <div class="stat-icon" style={{ background: 'var(--blue-soft)', color: 'var(--blue)', width: 84, height: 84, borderRadius: 24, margin: '0 auto 14px' }}>
          <ScanBarcode size={44} />
        </div>
        <h2 style={{ margin: 0 }}>کاڵاکان یەک لە دوای یەک سکان بکە</h2>
        <p class="muted">
          کاڵای نوێ: ناو و نرخ بنووسە و Enter دابگرە. کاڵای پێشوو: ڕاستەوخۆ بۆ گۆڕینی نرخ دەکرێتەوە.
        </p>
        <button class="btn soft" onClick={() => setEdit({})}>
          <PackagePlus size={18} /> کاڵای بێ بارکۆد
        </button>
      </div>
      <div class="card">
        <div class="card-head">
          <PackageCheck size={20} /> لەم دانیشتنەدا زیاد کران
          <span class="grow" />
          <span class="badge green">
            <Num>{added.length}</Num>
          </span>
        </div>
        {added.length === 0 ? (
          <Empty title="هێشتا هیچ" />
        ) : (
          added.map((p) => (
            <div key={p.id} class="list-item">
              <ProductBadge product={p} size={34} />
              <b class="grow">{p.name}</b>
              <Money value={p.price} />
            </div>
          ))
        )}
      </div>
      {edit && (
        <ProductEditor
          product={edit.product}
          initialBarcode={edit.code}
          onClose={() => setEdit(null)}
          onSaved={(p) => {
            if (!edit.product) setAdded((a) => [p, ...a]);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Receive stock

interface RecvLine {
  product: Product;
  qty: string;
  cost: number | null;
  expiry: string;
}

function ReceiveStock() {
  const [lines, setLines] = useState<RecvLine[]>([]);
  const [supplier, setSupplier] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [create, setCreate] = useState<string | null>(null);
  const [history, setHistory] = useState<{ number: number; at: number; supplier: string; count: number; total: number }[]>([]);

  useEffect(() => {
    void db.receipts.orderBy('at').reverse().limit(8).toArray().then((r) => setHistory(r.map((x) => ({ number: x.number, at: x.at, supplier: x.supplier, count: x.lines.length, total: x.totalCost }))));
  }, [busy]);

  function add(product: Product, packSize = 1) {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.product.id === product.id);
      if (i >= 0) {
        const next = [...ls];
        const cur = parseQtyToMilli(next[i].qty) ?? 0;
        next[i] = { ...next[i], qty: formatQty(cur + packSize * 1000) };
        return [next[i], ...next.filter((_, j) => j !== i)];
      }
      return [{ product, qty: formatQty(packSize * 1000), cost: product.cost || null, expiry: '' }, ...ls];
    });
  }

  useEffect(() =>
    scanner.push((code) => {
      if (create) return false;
      const hit = lookupBarcode(code);
      if (hit) {
        sounds.beep();
        add(hit.product, hit.barcode.packSize);
      } else {
        sounds.error();
        if (has('addProduct')) setCreate(code);
        else toast('ئەم بارکۆدە نەناسراوە', 'error');
      }
      return true;
    }),
  );

  async function save() {
    const parsed: ReceiptLine[] = [];
    for (const l of lines) {
      const m = parseQtyToMilli(l.qty);
      if (!m || m <= 0) return toast(`بڕی «${l.product.name}» هەڵەیە`, 'error');
      parsed.push({ productId: l.product.id, name: l.product.name, qtyMilli: m, unitCost: has('viewCost') ? l.cost : null, expiry: l.expiry || null });
    }
    setBusy(true);
    try {
      await receiveStock(parsed, supplier, note, actor(), settings.value.schedule);
      await refreshProducts(parsed.map((p) => p.productId));
      setLines([]);
      setSupplier('');
      setNote('');
      toast('کاڵاکان خرانە سەر کۆگا', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  const total = lines.reduce((s, l) => s + (l.cost ? Math.round((l.cost * (parseQtyToMilli(l.qty) ?? 0)) / 1000) : 0), 0);

  return (
    <div class="col" style={{ gap: 16 }}>
      <div class="card">
        <div class="card-head">
          <Truck size={20} /> کاڵاکان سکان بکە کە هاتوون
          <span class="grow" />
          <input class="input" style={{ width: 240, minHeight: 40 }} placeholder="ناوی فرۆشیار (ئارەزوومەندانە)" value={supplier} onInput={(e) => setSupplier((e.target as HTMLInputElement).value)} />
        </div>
        {lines.length === 0 ? (
          <Empty icon={<ScanBarcode size={48} />} title="کاڵاکان سکان بکە" text="هەر سکانێک یەک دانە زیاد دەکات؛ سکانی کارتۆن ژمارەی دانەکانی زیاد دەکات" />
        ) : (
          <table class="table">
            <thead>
              <tr>
                <th>کاڵا</th>
                <th style={{ width: 140 }}>بڕ</th>
                {has('viewCost') && <th style={{ width: 200 }}>نرخی کڕینی یەکە</th>}
                <th style={{ width: 180 }}>بەسەرچوون</th>
                <th style={{ width: 60 }} />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.product.id}>
                  <td>
                    <div class="row">
                      <ProductBadge product={l.product} size={32} />
                      <b>{l.product.name}</b>
                    </div>
                  </td>
                  <td>
                    <input class="input num" dir="ltr" value={l.qty} onInput={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: (e.target as HTMLInputElement).value } : x)))} />
                  </td>
                  {has('viewCost') && (
                    <td>
                      <MoneyInput value={l.cost} onChange={(v) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, cost: v } : x)))} />
                    </td>
                  )}
                  <td>
                    <DateInput value={l.expiry} allowClear placeholder="—" title="بەرواری بەسەرچوون" onChange={(v) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, expiry: v } : x)))} />
                  </td>
                  <td>
                    <button class="btn sm ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="لابردن">
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {lines.length > 0 && (
          <div class="dialog-foot">
            <input class="input grow" placeholder="تێبینی" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} />
            {has('viewCost') && total > 0 && (
              <b style={{ alignSelf: 'center' }}>
                کۆ: <Money value={total} />
              </b>
            )}
            <button class="btn primary" disabled={busy} onClick={() => void save()}>
              <PackageCheck size={18} /> خستنە سەر کۆگا
            </button>
          </div>
        )}
      </div>
      {history.length > 0 && (
        <div class="card">
          <div class="card-head">دوایین وەرگرتنەکان</div>
          {history.map((h) => (
            <div key={h.number} class="list-item">
              <span class="badge">
                <Num>#{h.number}</Num>
              </span>
              <span class="grow">{h.supplier || '—'}</span>
              <span class="muted">
                <Num>{h.count}</Num> جۆر
              </span>
              {has('viewCost') && <Money value={h.total} />}
              <span class="hint">
                <Num>{formatDateTime(h.at)}</Num>
              </span>
            </div>
          ))}
        </div>
      )}
      {create && <ProductEditor initialBarcode={create} onClose={() => setCreate(null)} onSaved={(p) => add(p)} />}
    </div>
  );
}

// ---------------------------------------------------------------- Stock count

function StockCountView() {
  const [count, setCount] = useState<StockCount | null>(null);
  const [entry, setEntry] = useState<Product | null>(null);
  const [qty, setQty] = useState('');

  useEffect(() => {
    void db.counts.where('status').equals('open').first().then((c) => setCount(c ?? null));
  }, []);

  useEffect(() =>
    scanner.push((code) => {
      if (!count) return false;
      const hit = lookupBarcode(code);
      if (!hit) {
        sounds.error();
        toast('ئەم بارکۆدە نەناسراوە', 'error');
        return true;
      }
      sounds.beep();
      const existing = count.lines.find((l) => l.productId === hit.product.id);
      setQty(existing ? formatQty(existing.countedMilli + hit.barcode.packSize * 1000) : formatQty(hit.barcode.packSize * 1000));
      setEntry(hit.product);
      return true;
    }),
  );

  async function begin() {
    setCount(await startCount(actor()));
  }

  async function saveLine() {
    if (!count || !entry) return;
    const m = parseQtyToMilli(qty);
    if (m === null) return toast('بڕ هەڵەیە', 'error');
    setCount(await setCountLine(count.id, entry, m));
    setEntry(null);
  }

  async function apply() {
    if (!count) return;
    const diffs = count.lines.filter((l) => l.countedMilli !== l.expectedMilli).length;
    if (!(await confirmAction('جێبەجێکردنی ژماردن', `${diffs} جیاوازی دەچێتە سەر کۆگا. ئەم کارە لە تۆماری چاودێریدا دەنووسرێت.`, { confirmLabel: 'جێبەجێکردن' }))) return;
    try {
      if (!isManager.value) await requestApproval('stock_count', 'جێبەجێکردنی ژماردنی کۆگا');
      await applyCount(count.id, actor());
      await refreshProducts(count.lines.map((l) => l.productId));
      toast('کۆگا نوێ کرایەوە', 'success');
      setCount(null);
    } catch (e) {
      if ((e as Error).message !== 'cancelled') toast(errorMessage(e), 'error');
    }
  }

  if (!count) {
    return (
      <div class="card card-pad" style={{ textAlign: 'center', padding: 40 }}>
        <ListChecks size={48} color="var(--blue)" />
        <h2>ژماردنی کۆگا</h2>
        <p class="muted" style={{ maxWidth: 560, margin: '0 auto 16px' }}>
          کاڵاکانی سەر ڕەفەکان سکان بکە و ژمارەکەیان بنووسە. سیستەمەکە جیاوازیی نێوان ژمارەی ڕاستەقینە و ژمارەی ناو سیستەم پیشان دەدات. فرۆشتن لە کاتی ژماردندا بەردەوام دەبێت.
        </p>
        <button class="btn primary lg" onClick={() => void begin()}>
          دەستپێکردنی ژماردن
        </button>
      </div>
    );
  }

  const value = (milli: number, p?: Product) => (p ? Math.round((p.cost * milli) / 1000) : 0);
  const products = new Map(allProducts().map((p) => [p.id, p]));
  const lossValue = count.lines.reduce((s, l) => s + value(l.countedMilli - l.expectedMilli, products.get(l.productId)), 0);

  return (
    <div class="col" style={{ gap: 14 }}>
      <div class="card">
        <div class="card-head">
          <ListChecks size={20} /> ژماردنی کراوە (<Num>{count.lines.length}</Num> کاڵا)
          <span class="grow" />
          {has('viewCost') && (
            <span class={`badge ${lossValue < 0 ? 'red' : 'green'}`}>
              جیاوازی بە پارە: <Money value={lossValue} />
            </span>
          )}
          <button class="btn sm soft" onClick={() => void cancelCount(count.id, actor()).then(() => setCount(null))}>
            هەڵوەشاندنەوە
          </button>
          <button class="btn sm primary" disabled={count.lines.length === 0} onClick={() => void apply()}>
            جێبەجێکردن
          </button>
        </div>
        {count.lines.length === 0 ? (
          <Empty icon={<ScanBarcode size={48} />} title="کاڵاکان سکان بکە" />
        ) : (
          <table class="table">
            <thead>
              <tr>
                <th>کاڵا</th>
                <th class="end">لە سیستەم</th>
                <th class="end">ژمێردراو</th>
                <th class="end">جیاوازی</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {count.lines.map((l) => {
                const d = l.countedMilli - l.expectedMilli;
                return (
                  <tr key={l.productId}>
                    <td style={{ fontWeight: 700 }}>{l.name}</td>
                    <td class="end">
                      <Qty milli={l.expectedMilli} unit={l.unit} />
                    </td>
                    <td class="end">
                      <Qty milli={l.countedMilli} unit={l.unit} />
                    </td>
                    <td class="end">
                      <span class={`badge ${d < 0 ? 'red' : d > 0 ? 'blue' : 'green'}`}>
                        <Num>{d > 0 ? '+' : ''}{formatQty(d)}</Num>
                      </span>
                    </td>
                    <td>
                      <button class="btn sm ghost" onClick={() => void removeCountLine(count.id, l.productId).then(() => db.counts.get(count.id)).then((c) => setCount(c ?? null))}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {entry && (
        <Dialog title={entry.name} size="narrow" onClose={() => setEntry(null)} footer={<button class="btn blue block" onClick={() => void saveLine()}>پاشەکەوت</button>}>
          <div class="col" style={{ gap: 12 }}>
            <div class="muted">
              لە سیستەمدا: <Qty milli={entry.stockMilli} unit={entry.unit} />
            </div>
            <input class="input lg num" dir="ltr" value={qty} onInput={(e) => setQty((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === 'Enter' && void saveLine()} data-autofocus />
            <NumPad decimal={entry.unit === 'kg'} extra="00" onKey={(k) => setQty((t) => applyPadKey(t, k, 8))} />
          </div>
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Barcode sheet

function LabelSheet() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(allProducts().filter((p) => p.active && barcodesOf(p.id).some((b) => b.internal)).map((p) => p.id)));
  const [q, setQ] = useState('');
  const candidates = useMemo(() => {
    const nq = normalizeForSearch(q);
    return allProducts()
      .filter((p) => p.active && barcodesOf(p.id).length > 0 && matchesQuery(p.nameNorm, nq))
      .sort((a, b) => Number(barcodesOf(b.id).some((x) => x.internal)) - Number(barcodesOf(a.id).some((x) => x.internal)) || a.name.localeCompare(b.name))
      .slice(0, 300);
  }, [q, catalogVersion.value]);

  async function print() {
    const items = allProducts().filter((p) => selected.has(p.id));
    if (items.length === 0) return toast('هیچ کاڵایەک هەڵنەبژێردراوە', 'error');
    const cells = items
      .map((p) => {
        const code = (barcodesOf(p.id).find((b) => b.internal) ?? barcodesOf(p.id)[0]).code;
        const img = p.image ? `<img src="${p.image}" alt="">` : '';
        return `<div class="cell">${img}<div class="n">${p.name.replace(/[<>&]/g, '')}</div><div class="p num">${formatNumber(p.price)} د.ع${p.unit === 'kg' ? ' / کیلۆ' : ''}</div><div class="b">${barcodeSvg(code, { height: 44, width: 1.5 })}</div></div>`;
      })
      .join('');
    const head = `<div class="title">${settings.value.market.name}، دەفتەری بارکۆد، ${formatDate(businessDate.value)}</div>`;
    await printHtml(
      head + `<div class="grid">${cells}</div>`,
      `.title{font-weight:800;font-size:14pt;margin-bottom:4mm}
       .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}
       .cell{border:1px solid #999;border-radius:3mm;padding:3mm;text-align:center;break-inside:avoid;min-height:42mm;display:flex;flex-direction:column;align-items:center;gap:1mm}
       .cell img{width:14mm;height:14mm;object-fit:cover;border-radius:2mm}
       .n{font-weight:800;font-size:11pt;line-height:1.3}
       .p{font-size:10pt}
       .b svg{max-width:100%;height:auto}`,
    );
  }

  return (
    <div class="col" style={{ gap: 14 }}>
      <div class="card card-pad">
        <div class="row wrap">
          <div class="grow">
            <b>دەفتەری بارکۆد بۆ کاڵای بێ بارکۆد</b>
            <div class="hint">لاپەڕەیەکی A4: وێنە، ناو، نرخ و بارکۆد. لە هەر چاپخانەیەک چاپی بکە (یان «Save as PDF»)، لامینێتی بکە و لای کاشێر دایبنێ.</div>
          </div>
          <button class="btn primary" onClick={() => void print()}>
            <Printer size={18} /> چاپکردن / PDF (<Num>{selected.size}</Num>)
          </button>
        </div>
      </div>
      <div class="card">
        <div class="card-head">
          <div class="input-wrap grow">
            <Search size={18} />
            <input class="input" placeholder="گەڕان" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
          </div>
          <button class="btn sm soft" onClick={() => setSelected(new Set())}>
            لابردنی هەموو
          </button>
        </div>
        {candidates.length === 0 && <Empty title="هیچ کاڵایەکی بارکۆددار نییە" text="بۆ کاڵای بێ بارکۆد، لە دەستکاریکردنی کاڵادا «بارکۆدی ناوخۆیی» دروست بکە" />}
        {candidates.map((p) => (
          <label key={p.id} class="list-item" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              style={{ width: 20, height: 20 }}
              checked={selected.has(p.id)}
              onChange={(e) => {
                const next = new Set(selected);
                if ((e.target as HTMLInputElement).checked) next.add(p.id);
                else next.delete(p.id);
                setSelected(next);
              }}
            />
            <ProductBadge product={p} size={32} />
            <b class="grow">{p.name}</b>
            {barcodesOf(p.id).some((b) => b.internal) && <span class="badge orange">ناوخۆیی</span>}
            <Money value={p.price} />
          </label>
        ))}
      </div>
    </div>
  );
}

