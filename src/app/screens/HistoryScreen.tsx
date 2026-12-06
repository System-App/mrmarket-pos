import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Banknote, HandCoins, Printer, ReceiptText, Search, ShieldCheck, Undo2 } from 'lucide-preact';
import { formatDateTime, formatTime12 } from '../../core/dates';
import { formatNumber, formatQty } from '../../core/money';
import { toLatinDigits } from '../../core/text';
import { db } from '../../db/db';
import type { ReturnDoc, Sale, SaleLine } from '../../db/types';
import { createReturn, refundAmount } from '../../db/sales';
import { scanner } from '../../services/scanner';
import { sounds } from '../../services/sound';
import { printReceipt } from '../../services/print';
import { actor, has, refreshShift, requirePermission } from '../session';
import { businessDate, confirmAction, errorMessage, openShift, settings, toast } from '../state';
import { refreshProducts } from '../catalog';
import { navigate, queryParam, route } from '../router';
import { useLive } from '../useLive';
import { DayNav } from '../components/pickers';
import { Dialog, Empty, Field, Money, Num, Segmented, Switch } from '../components/ui';

type View = 'sales' | 'returns';
type PayFilter = 'all' | 'cash' | 'credit' | 'returned';

/** "S123" printed on receipts, or a plain number typed by hand. */
export function saleNumberFromCode(raw: string): number | null {
  const m = /^S?(\d{1,9})$/i.exec(toLatinDigits(raw).trim());
  return m ? Number(m[1]) : null;
}

export function HistoryScreen() {
  const [date, setDate] = useState(businessDate.value);
  const [view, setView] = useState<View>('sales');
  const [pay, setPay] = useState<PayFilter>('all');
  const [cashier, setCashier] = useState('');
  const [numberQuery, setNumberQuery] = useState('');
  const [openSale, setOpenSale] = useState<Sale | null>(null);

  const sales = useLive(() => db.sales.where('businessDate').equals(date).reverse().sortBy('number'), [date]);
  const returns = useLive(() => db.returns.where('businessDate').equals(date).reverse().sortBy('number'), [date]);

  async function openByNumber(n: number) {
    const sale = await db.sales.where('number').equals(n).first();
    if (!sale) {
      sounds.error();
      toast(`فرۆشتنی ژمارە ${formatNumber(n)} نەدۆزرایەوە`, 'error');
      return;
    }
    sounds.beep();
    setOpenSale(sale);
  }

  // Opened from another screen with ?sale=123 (e.g. a receipt scanned at the till).
  useEffect(() => {
    const n = Number(queryParam('sale'));
    if (n > 0) {
      void openByNumber(n);
      navigate('/history');
    }
  }, [route.value]);

  useEffect(
    () =>
      scanner.push((code) => {
        const n = saleNumberFromCode(code);
        if (n === null) return false;
        void openByNumber(n);
        return true;
      }),
    [],
  );

  const cashiers = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sales ?? []) map.set(s.userId, s.userName);
    return [...map.entries()];
  }, [sales]);

  const list = (sales ?? []).filter((s) => {
    if (cashier && s.userId !== cashier) return false;
    if (pay === 'cash' && s.creditPart > 0) return false;
    if (pay === 'credit' && s.creditPart === 0) return false;
    if (pay === 'returned' && s.status === 'done') return false;
    return true;
  });

  const sum = (sales ?? []).reduce(
    (a, s) => ({ count: a.count + 1, total: a.total + s.total, cash: a.cash + s.cashPart, credit: a.credit + s.creditPart }),
    { count: 0, total: 0, cash: 0, credit: 0 },
  );
  const returned = (returns ?? []).reduce((a, r) => a + r.total, 0);

  return (
    <div class="page">
      <div class="page-head">
        <DayNav value={date} onChange={setDate} max={businessDate.value} />
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'sales', label: 'فرۆشتنەکان' },
            { value: 'returns', label: 'گەڕاندنەوەکان' },
          ]}
        />
        <div class="grow" />
        <form
          class="input-wrap"
          style={{ width: 280 }}
          onSubmit={(e) => {
            e.preventDefault();
            const n = saleNumberFromCode(numberQuery);
            if (n !== null) void openByNumber(n);
            setNumberQuery('');
          }}
        >
          <Search size={18} />
          <input class="input" inputMode="numeric" placeholder="ژمارەی وەسڵ، یان سکانی بکە" value={numberQuery} onInput={(e) => setNumberQuery((e.target as HTMLInputElement).value)} />
        </form>
      </div>

      <div class="grid-4" style={{ marginBottom: 14 }}>
        <SummaryStat label="ژمارەی فرۆشتن" value={<Num>{formatNumber(sum.count)}</Num>} />
        <SummaryStat label="کۆی فرۆشتن" value={<Money value={sum.total} />} />
        <SummaryStat label="کاش / قەرز" value={<span><Money value={sum.cash} currency={false} /> <span class="faint">/</span> <Money value={sum.credit} currency={false} /></span>} />
        <SummaryStat label="گەڕاندنەوە" value={<Money value={returned} />} tone={returned > 0 ? 'red' : undefined} />
      </div>

      {view === 'sales' ? (
        <>
          <div class="row wrap" style={{ marginBottom: 12 }}>
            {(
              [
                ['all', 'هەموو'],
                ['cash', 'کاش'],
                ['credit', 'قەرز'],
                ['returned', 'گەڕاوە'],
              ] as [PayFilter, string][]
            ).map(([id, label]) => (
              <button key={id} class={`btn sm ${pay === id ? 'blue' : 'soft'}`} onClick={() => setPay(id)}>
                {label}
              </button>
            ))}
            {cashiers.length > 1 && (
              <select class="select" style={{ width: 200, minHeight: 40 }} value={cashier} onChange={(e) => setCashier((e.target as HTMLSelectElement).value)}>
                <option value="">هەموو کاشێرەکان</option>
                {cashiers.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div class="card" style={{ overflow: 'hidden' }}>
            {sales === undefined ? null : list.length === 0 ? (
              <Empty icon={<ReceiptText size={48} />} title="هیچ فرۆشتنێک نییە" text={sales.length ? 'هیچ فرۆشتنێک لەگەڵ ئەم فلتەرە ناگونجێت' : 'لەم ڕۆژەدا هیچ فرۆشتنێک تۆمار نەکراوە'} />
            ) : (
              <table class="table">
                <thead>
                  <tr>
                    <th>ژمارە</th>
                    <th>کات</th>
                    <th>کاشێر</th>
                    <th>کاڵا</th>
                    <th>پارەدان</th>
                    <th class="end">کۆ</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id} class="clickable" onClick={() => setOpenSale(s)}>
                      <td>
                        <b>
                          <Num>#{s.number}</Num>
                        </b>
                      </td>
                      <td>
                        <Num>{formatTime12(s.createdAt)}</Num>
                      </td>
                      <td>{s.userName}</td>
                      <td class="muted">{itemsLabel(s.lines)}</td>
                      <td>
                        <PayBadges sale={s} />
                      </td>
                      <td class="end">
                        <b>
                          <Money value={s.total} />
                        </b>
                        {s.returnedTotal > 0 && (
                          <div class="hint danger-text">
                            <Money value={-s.returnedTotal} sign />
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : (
        <ReturnsList returns={returns} onOpenSale={(n) => void openByNumber(n)} />
      )}

      {openSale && <SaleDetail saleId={openSale.id} onClose={() => setOpenSale(null)} />}
    </div>
  );
}

function SummaryStat({ label, value, tone }: { label: string; value: ComponentChildren; tone?: 'red' }) {
  return (
    <div class="card stat">
      <span class="label">{label}</span>
      <span class={`value ${tone === 'red' ? 'danger-text' : ''}`} style={{ fontSize: 22 }}>
        {value}
      </span>
    </div>
  );
}

export function itemsLabel(lines: SaleLine[]): string {
  const pieces = lines.reduce((n, l) => n + (l.unit === 'kg' ? 1 : l.qtyMilli / 1000), 0);
  const first = lines[0]?.name ?? '';
  return lines.length > 1 ? `${first} و ${formatNumber(lines.length - 1)} کاڵای تر (${formatQty(pieces * 1000)})` : `${first} (${formatQty(pieces * 1000)})`;
}

export function PayBadges({ sale }: { sale: Sale }) {
  return (
    <span class="row" style={{ gap: 6, flexWrap: 'wrap' }}>
      {sale.cashPart > 0 && (
        <span class="badge green">
          <Banknote size={14} /> کاش
        </span>
      )}
      {sale.creditPart > 0 && (
        <span class="badge orange">
          <HandCoins size={14} /> قەرز · {sale.customerName}
        </span>
      )}
      {sale.status === 'returned' && <span class="badge red">گەڕاوە</span>}
      {sale.status === 'partial-return' && <span class="badge yellow">بەشێکی گەڕاوە</span>}
      {sale.approvals.length > 0 && (
        <span class="badge blue" title="ڕەزامەندی بەڕێوەبەری تێدایە">
          <ShieldCheck size={14} />
        </span>
      )}
    </span>
  );
}

function ReturnsList({ returns, onOpenSale }: { returns: ReturnDoc[] | undefined; onOpenSale: (n: number) => void }) {
  if (returns === undefined) return null;
  return (
    <div class="card" style={{ overflow: 'hidden' }}>
      {returns.length === 0 ? (
        <Empty icon={<Undo2 size={48} />} title="هیچ گەڕاندنەوەیەک نییە" />
      ) : (
        <table class="table">
          <thead>
            <tr>
              <th>ژمارە</th>
              <th>کات</th>
              <th>فرۆشتن</th>
              <th>کاشێر</th>
              <th>هۆکار</th>
              <th class="end">کاش</th>
              <th class="end">لە قەرز</th>
              <th class="end">کۆ</th>
            </tr>
          </thead>
          <tbody>
            {returns.map((r) => (
              <tr key={r.id} class="clickable" onClick={() => onOpenSale(r.saleNumber)}>
                <td>
                  <Num>R{r.number}</Num>
                </td>
                <td>
                  <Num>{formatTime12(r.createdAt)}</Num>
                </td>
                <td>
                  <Num>#{r.saleNumber}</Num>
                </td>
                <td>{r.userName}</td>
                <td class="muted">{r.reason}</td>
                <td class="end">{r.cashRefund ? <Money value={r.cashRefund} /> : '—'}</td>
                <td class="end">{r.debtReduce ? <Money value={r.debtReduce} /> : '—'}</td>
                <td class="end">
                  <b class="danger-text">
                    <Money value={r.total} />
                  </b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function lineQtyLabel(l: Pick<SaleLine, 'unit' | 'packSize'>, milli: number): string {
  if (l.unit === 'kg') return `${formatQty(milli)} کیلۆ`;
  return l.packSize > 1 ? `${formatQty(milli)} × پاکەتی ${l.packSize}` : `${formatQty(milli)} دانە`;
}

export function SaleDetail({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const sale = useLive(() => db.sales.get(saleId), [saleId]);
  const returns = useLive(() => db.returns.where('saleId').equals(saleId).sortBy('number'), [saleId]);
  const [returning, setReturning] = useState(false);
  if (!sale) return null;
  const canReturn = sale.status !== 'returned';

  return (
    <Dialog
      title={
        <span>
          فرۆشتنی <Num>#{sale.number}</Num>
        </span>
      }
      icon={<ReceiptText size={22} color="var(--blue)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          {canReturn && (
            <button class="btn danger" onClick={() => setReturning(true)}>
              <Undo2 size={18} /> گەڕاندنەوە
            </button>
          )}
          {settings.value.printing.enabled && (
            <button class="btn soft" onClick={() => void printReceipt(sale).catch((e) => toast(errorMessage(e), 'error'))}>
              <Printer size={18} /> چاپکردنەوەی وەسڵ
            </button>
          )}
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            داخستن
          </button>
        </>
      }
    >
      <div class="row wrap" style={{ gap: 18, marginBottom: 12 }}>
        <span class="muted">
          کات: <Num>{formatDateTime(sale.createdAt)}</Num>
        </span>
        <span class="muted">کاشێر: {sale.userName}</span>
        {sale.customerName && <span class="muted">کڕیار: {sale.customerName}</span>}
        <PayBadges sale={sale} />
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        <table class="table">
          <thead>
            <tr>
              <th>کاڵا</th>
              <th>بڕ</th>
              <th class="end">نرخ</th>
              <th class="end">کۆ</th>
            </tr>
          </thead>
          <tbody>
            {sale.lines.map((l) => (
              <tr key={l.key}>
                <td>
                  <div style={{ fontWeight: 700 }}>{l.name}</div>
                  {l.originalPrice !== null && l.originalPrice !== l.unitPrice && (
                    <div class="hint">
                      نرخ گۆڕدرا لە <Money value={l.originalPrice} />
                    </div>
                  )}
                  {l.returnedMilli > 0 && <span class="badge red">{lineQtyLabel(l, l.returnedMilli)} گەڕاوە</span>}
                </td>
                <td>
                  <Num>{lineQtyLabel(l, l.qtyMilli)}</Num>
                </td>
                <td class="end">
                  <Money value={l.unitPrice} />
                </td>
                <td class="end">
                  <b>
                    <Money value={l.total} />
                  </b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="totals-box">
        {sale.discount > 0 && (
          <>
            <Row label="کۆی کاڵاکان" value={<Money value={sale.subtotal} />} />
            <Row label="داشکاندن" value={<Money class="danger-text" value={-sale.discount} sign />} />
          </>
        )}
        <Row label="کۆی گشتی" value={<Money value={sale.total} />} strong />
        {sale.cashPart > 0 && <Row label="بە کاش" value={<Money value={sale.cashPart} />} />}
        {sale.cashReceived > 0 && <Row label="وەرگیرا" value={<Money value={sale.cashReceived} />} />}
        {sale.change > 0 && <Row label="باقی دراوە" value={<Money value={sale.change} />} />}
        {sale.creditPart > 0 && <Row label={`قەرز لەسەر ${sale.customerName}`} value={<Money value={sale.creditPart} />} />}
        {sale.returnedTotal > 0 && <Row label="گەڕاوە" value={<Money class="danger-text" value={-sale.returnedTotal} sign />} />}
      </div>
      {sale.approvals.length > 0 && (
        <div class="hint" style={{ marginTop: 10 }}>
          <ShieldCheck size={14} /> ڕەزامەندی: {sale.approvals.map((a) => `${approvalLabel(a.action)} (${a.byName})`).join('، ')}
        </div>
      )}
      {(returns ?? []).length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div class="label" style={{ marginBottom: 6 }}>
            گەڕاندنەوەکان
          </div>
          {(returns ?? []).map((r) => (
            <div key={r.id} class="list-item" style={{ padding: '8px 0' }}>
              <Undo2 size={16} />
              <div class="grow">
                <Num>R{r.number}</Num> · <Num>{formatDateTime(r.createdAt)}</Num> · {r.userName} · {r.reason}
                <div class="hint">{r.lines.map((l) => `${l.name} (${lineQtyLabel(l, l.qtyMilli)})`).join('، ')}</div>
              </div>
              <b class="danger-text">
                <Money value={r.total} />
              </b>
            </div>
          ))}
        </div>
      )}
      {returning && <ReturnDialog sale={sale} onClose={() => setReturning(false)} />}
    </Dialog>
  );
}

function Row({ label, value, strong }: { label: string; value: ComponentChildren; strong?: boolean }) {
  return (
    <div class={`totals-row ${strong ? 'strong' : ''}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

export function approvalLabel(action: string): string {
  const labels: Record<string, string> = {
    creditSale: 'فرۆشتن بە قەرز',
    discount: 'داشکاندن',
    openPrice: 'کاڵای گشتی',
    changePriceAtSale: 'گۆڕینی نرخ',
    removeLine: 'لابردنی کاڵا',
    clearCart: 'هەڵوەشاندنەوە',
    refund: 'گەڕاندنەوە',
    overLimit: 'تێپەڕاندنی سنووری قەرز',
  };
  return labels[action] ?? action;
}

const REASONS = ['کڕیار پەشیمان بووەوە', 'کاڵاکە خراپ / تێکچووە', 'بەسەرچووە', 'هەڵەی کاشێر'];

function ReturnDialog({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const open = sale.lines.filter((l) => l.qtyMilli - l.returnedMilli > 0);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [restock, setRestock] = useState<Record<string, boolean>>(() => Object.fromEntries(open.map((l) => [l.key, l.productId !== null])));
  const [reason, setReason] = useState('');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const shift = openShift.value;

  const stepOf = (l: SaleLine) => (l.unit === 'kg' ? l.qtyMilli - l.returnedMilli : 1000);
  const remaining = (l: SaleLine) => l.qtyMilli - l.returnedMilli;

  function setLine(l: SaleLine, v: number) {
    setQty((q) => ({ ...q, [l.key]: Math.max(0, Math.min(remaining(l), v)) }));
  }

  function pickReason(r: string) {
    setReason(r);
    // Damaged or expired goods do not go back on the shelf.
    const back = !(r === REASONS[1] || r === REASONS[2]);
    setRestock(Object.fromEntries(open.map((l) => [l.key, back && l.productId !== null])));
  }

  // Preview of the refund, same rules as createReturn.
  const picked = open.filter((l) => (qty[l.key] ?? 0) > 0);
  let total = picked.reduce((s, l) => s + refundAmount(sale, l, qty[l.key]), 0);
  const full = sale.lines.every((l) => l.returnedMilli + (qty[l.key] ?? 0) === l.qtyMilli);
  if (full) total = sale.total - sale.returnedTotal;
  total = Math.min(total, sale.total - sale.returnedTotal);

  const finalReason = reason === 'other' ? other.trim() : reason;

  async function submit() {
    if (!shift) return;
    if (picked.length === 0) return toast('هیچ کاڵایەک هەڵنەبژێردراوە', 'error');
    if (!finalReason) return toast('هۆکاری گەڕاندنەوە بنووسە', 'error');
    let approval;
    try {
      approval = await requirePermission('refund', 'گەڕاندنەوەی کاڵا');
    } catch {
      return;
    }
    const ok = await confirmAction('گەڕاندنەوە', `${formatNumber(total)} د.ع دەگەڕێنرێتەوە. دڵنیایت؟`, { confirmLabel: 'بەڵێ، بیگەڕێنەوە' });
    if (!ok) return;
    setBusy(true);
    try {
      const doc = await createReturn({
        saleId: sale.id,
        lines: picked.map((l) => ({ key: l.key, qtyMilli: qty[l.key], restock: restock[l.key] ?? false })),
        reason: finalReason,
        actor: actor(),
        shiftId: shift.id,
        approvals: approval ? [approval] : [],
        schedule: settings.value.schedule,
      });
      await refreshProducts(picked.map((l) => l.productId).filter((x): x is string => !!x));
      await refreshShift();
      sounds.success();
      toast(
        doc.debtReduce > 0
          ? `گەڕاندنەوە تۆمار کرا: ${formatNumber(doc.cashRefund)} د.ع کاش، ${formatNumber(doc.debtReduce)} د.ع لە قەرز کەم کرایەوە`
          : `گەڕاندنەوە تۆمار کرا: ${formatNumber(doc.cashRefund)} د.ع بدەرەوە بە کڕیار`,
        'success',
        5000,
      );
      onClose();
    } catch (e) {
      sounds.error();
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={
        <span>
          گەڕاندنەوە لە فرۆشتنی <Num>#{sale.number}</Num>
        </span>
      }
      icon={<Undo2 size={22} color="var(--danger)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button class="btn danger lg" disabled={busy || !shift || picked.length === 0 || !finalReason} onClick={() => void submit()}>
            <Undo2 size={20} /> گەڕاندنەوەی <Money value={total} />
          </button>
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
        </>
      }
    >
      {!shift && <div class="banner warn" style={{ borderRadius: 12, marginBottom: 12 }}>بۆ گەڕاندنەوە دەبێت شەفتێک کراوە بێت. لە بەشی شەفت، شەفت بکەرەوە.</div>}
      <div class="row" style={{ marginBottom: 10 }}>
        <span class="muted grow">بڕی گەڕاوە بۆ هەر کاڵایەک دیاری بکە</span>
        <button class="btn soft sm" onClick={() => setQty(Object.fromEntries(open.map((l) => [l.key, remaining(l)])))}>
          هەمووی
        </button>
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        {open.map((l) => {
          const q = qty[l.key] ?? 0;
          return (
            <div key={l.key} class="list-item">
              <div class="grow">
                <div style={{ fontWeight: 700 }}>{l.name}</div>
                <div class="hint">
                  فرۆشراو: <Num>{lineQtyLabel(l, l.qtyMilli)}</Num>
                  {l.returnedMilli > 0 && (
                    <>
                      {' '}
                      · پێشتر گەڕاوە: <Num>{lineQtyLabel(l, l.returnedMilli)}</Num>
                    </>
                  )}
                  {q > 0 && (
                    <>
                      {' '}
                      · <b>
                        <Money value={refundAmount(sale, l, q)} />
                      </b>
                    </>
                  )}
                </div>
              </div>
              {l.productId && (
                <label class="row" style={{ gap: 6, fontSize: 13 }}>
                  <Switch on={restock[l.key] ?? false} onChange={(v) => setRestock((r) => ({ ...r, [l.key]: v }))} label="گەڕانەوە بۆ کۆگا" />
                  <span class="muted">بۆ کۆگا</span>
                </label>
              )}
              {l.unit === 'kg' ? (
                <button class={`btn sm ${q > 0 ? 'danger' : 'soft'}`} onClick={() => setLine(l, q > 0 ? 0 : remaining(l))}>
                  {q > 0 ? 'دەگەڕێتەوە' : `گەڕاندنەوەی ${formatQty(remaining(l))} کیلۆ`}
                </button>
              ) : (
                <div class="qty-stepper">
                  <button onClick={() => setLine(l, q - stepOf(l))} disabled={q <= 0} aria-label="کەمکردنەوە">
                    −
                  </button>
                  <span class="q num">{formatQty(q)}</span>
                  <button onClick={() => setLine(l, q + stepOf(l))} disabled={q >= remaining(l)} aria-label="زیادکردن">
                    +
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Field label="هۆکار">
        <div class="row wrap" style={{ marginTop: 4 }}>
          {REASONS.map((r) => (
            <button key={r} class={`btn sm ${reason === r ? 'blue' : 'soft'}`} onClick={() => pickReason(r)}>
              {r}
            </button>
          ))}
          <button class={`btn sm ${reason === 'other' ? 'blue' : 'soft'}`} onClick={() => pickReason('other')}>
            هۆکاری تر
          </button>
        </div>
      </Field>
      {reason === 'other' && <input class="input" style={{ marginTop: 8 }} placeholder="هۆکار بنووسە" value={other} onInput={(e) => setOther((e.target as HTMLInputElement).value)} />}
      {sale.creditPart > 0 && total > 0 && (
        <div class="hint" style={{ marginTop: 10 }}>
          ئەم فرۆشتنە قەرزی تێدایە: سەرەتا لە قەرزی {sale.customerName} کەم دەکرێتەوە، ئینجا ئەوەی دەمێنێتەوە بە کاش دەدرێتەوە.
        </div>
      )}
      {!has('refund') && <div class="hint" style={{ marginTop: 8 }}>گەڕاندنەوە پێویستی بە PINی بەڕێوەبەرە.</div>}
    </Dialog>
  );
}
