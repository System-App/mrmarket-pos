import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Banknote, CircleAlert, HandCoins, PackagePlus, Printer, Scale, Search, ShieldCheck, Tag, Trash2, UserPlus, UserRound } from 'lucide-preact';
import { parseCustomerCard } from '../../core/barcode';
import { formatNumber, formatQty, lineTotal, parseQtyToMilli, quickCashOptions, roundToStep } from '../../core/money';
import { matchesQuery, normalizeForSearch, toLatinDigits } from '../../core/text';
import { db } from '../../db/db';
import type { Barcode, CartLine, Customer, HeldCart, Product, Sale, User } from '../../db/types';
import { completeSale } from '../../db/sales';
import { dropHeld, holdCart as holdCartOp } from '../../db/held';
import { verifyUserPin, lockRemainingMs } from '../../db/users';
import { scanner } from '../../services/scanner';
import { sounds } from '../../services/sound';
import { actor, has, requestApproval, requirePermission, stepIn, login } from '../session';
import { currentUser, openShift, settings, toast, errorMessage, confirmAction } from '../state';
import { refreshProducts } from '../catalog';
import { addOpenPrice, cart, cartApprovals, cartDiscount, cartSubtotal, cartTotal, replaceCart, setLinePrice, setLineQty, totalFor } from '../cart';
import { ProductBadge } from '../components/ProductBadge';
import { Avatar, Dialog, Field, Money, MoneyInput, Num, NumPad, PinEntry, Qty, Segmented, Spinner, Switch, applyPadKey } from '../components/ui';
import { ProductEditor } from './ProductEditor';
import { CustomerEditor } from './CustomersScreen';
import { formatTime12 } from '../../core/dates';

// ---------------------------------------------------------------- Payment

export function PayDialog({ credit, onClose, onDone }: { credit: boolean; onClose: () => void; onDone: (sale: Sale, print: boolean) => void }) {
  const total = cartTotal.value;
  const [mode, setMode] = useState<'cash' | 'credit'>(credit ? 'credit' : 'cash');
  const [received, setReceived] = useState<number | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [search, setSearch] = useState('');
  const [overLimit, setOverLimit] = useState<null | { byId: string; byName: string; at: number }>(null);
  const [creditApproval, setCreditApproval] = useState<null | { action: string; byId: string; byName: string; at: number }>(null);
  const [busy, setBusy] = useState(false);
  const [print, setPrint] = useState(settings.value.printing.printByDefault);
  const [newCustomer, setNewCustomer] = useState(false);
  const s = settings.value;

  useEffect(() => {
    void db.customers.toArray().then((all) => setCustomers(all.filter((c) => c.active).sort((a, b) => a.name.localeCompare(b.name))));
  }, []);

  // Credit needs permission; ask once when switching to credit.
  useEffect(() => {
    if (mode !== 'credit' || has('creditSale') || creditApproval) return;
    requirePermission('creditSale', 'فرۆشتن بە قەرز')
      .then((a) => a && setCreditApproval(a))
      .catch(() => setMode('cash'));
  }, [mode]);

  // Scanning a customer card selects the customer.
  useEffect(() =>
    scanner.push((code) => {
      const card = parseCustomerCard(code);
      if (!card) {
        sounds.error();
        return true;
      }
      const c = customers.find((x) => x.cardCode === card);
      if (c) {
        setMode('credit');
        setCustomer(c);
        setOverLimit(null);
        sounds.beep();
      } else {
        sounds.error();
        toast('ئەم کارتە بۆ هیچ کڕیارێک تۆمار نەکراوە', 'error');
      }
      return true;
    }),
  );

  const remaining = customer ? (customer.frozen ? 0 : Math.max(0, customer.limit - customer.balance)) : 0;
  const creditPart = mode === 'credit' && customer ? (overLimit ? total : Math.min(total, remaining)) : 0;
  const cashPart = total - creditPart;
  const effectiveReceived = received ?? cashPart;
  const change = effectiveReceived - cashPart;
  const enough = effectiveReceived >= cashPart;
  const usage = customer && customer.limit > 0 ? (customer.balance + creditPart) / customer.limit : 0;

  const filtered = useMemo(() => {
    const q = normalizeForSearch(search);
    const digits = toLatinDigits(search).replace(/\D/g, '');
    return customers.filter((c) => matchesQuery(c.nameNorm, q) || (digits.length >= 3 && c.phone.includes(digits))).slice(0, 30);
  }, [customers, search]);

  async function approveOverLimit() {
    try {
      const a = await requestApproval('over_limit', `زیاتر لە سنووری قەرزی ${customer?.name}`);
      if (a) setOverLimit({ byId: a.byId, byName: a.byName, at: a.at });
    } catch {
      /* cancelled */
    }
  }

  /** `tendered`: a cash button was tapped, so the sale finishes with that amount at once. */
  async function complete(tendered?: number) {
    if (busy) return;
    if (mode === 'credit' && !customer) {
      toast('کڕیار هەڵبژێرە', 'error');
      return;
    }
    const cashReceived = tendered ?? effectiveReceived;
    if (cashReceived < cashPart) {
      sounds.error();
      toast('پارەی وەرگیراو کەمە', 'error');
      return;
    }
    setBusy(true);
    try {
      const approvals = [...cartApprovals.value];
      if (creditApproval && creditPart > 0) approvals.push(creditApproval);
      if (overLimit && creditPart > 0) approvals.push({ action: 'over_limit', ...overLimit });
      const sale = await completeSale({
        lines: cart.value,
        discount: cartDiscount.value,
        cashReceived,
        creditPart,
        customerId: mode === 'credit' ? customer!.id : null,
        overLimitApproved: !!overLimit,
        approvals,
        actor: actor(),
        shiftId: openShift.value!.id,
        schedule: s.schedule,
        allowNegativeStock: s.sale.allowNegativeStock,
      });
      const ids = sale.lines.map((l) => l.productId).filter((x): x is string => !!x);
      replaceCart([]);
      await refreshProducts(ids);
      onDone(sale, print);
    } catch (e) {
      sounds.error();
      toast(errorMessage(e), 'error', 5000);
    } finally {
      setBusy(false);
    }
  }

  // Enter completes the sale from anywhere in the dialog, except inside another
  // field or on a focused button (which Enter presses instead).
  const completeRef = useRef(complete);
  completeRef.current = complete;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || newCustomer) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName)) return;
      e.preventDefault();
      void completeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newCustomer]);

  function padKey(k: string) {
    const cur = received === null ? '' : String(received);
    const next = applyPadKey(cur, k, 9);
    setReceived(next === '' ? null : Number(next));
  }

  return (
    <Dialog
      title="پارەدان"
      icon={<Banknote size={24} color="var(--orange)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          {s.printing.enabled && (
            <label class="row" style={{ gap: 8, fontWeight: 700 }}>
              <Switch on={print} onChange={setPrint} label="چاپی پسوولە" /> <Printer size={18} /> چاپی پسوولە
            </label>
          )}
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            گەڕانەوە <span class="kbd">Esc</span>
          </button>
          <button class="btn primary lg" style={{ minWidth: 220 }} disabled={busy || !enough || (mode === 'credit' && !customer)} onClick={() => void complete()}>
            {busy ? <Spinner /> : 'تەواوکردنی فرۆشتن'} <span class="kbd">Enter</span>
          </button>
        </>
      }
    >
      <div class="pay-grid">
        <div class="pay-summary">
          <div class="pay-due">
            <span class="pay-due-label">بڕی داواکراو</span>
            <div class="pay-total figure">
              <bdi class="num">{formatNumber(total)}</bdi>
              <span class="cur">د.ع</span>
            </div>
          </div>
          <Segmented
            value={mode}
            onChange={(v) => {
              setMode(v);
              setReceived(null);
            }}
            options={[
              { value: 'cash', label: <><Banknote size={20} /> کاش</> },
              { value: 'credit', label: <><HandCoins size={20} /> قەرز</> },
            ]}
          />
          {mode === 'credit' && !customer ? (
            <div class="pay-note soft">
              <UserRound size={22} />
              <span>کڕیارەکە هەڵبژێرە، یان کارتەکەی سکان بکە</span>
            </div>
          ) : (
            <div class="pay-lines">
              {creditPart > 0 && (
                <div class="pay-line">
                  <span>دەچێتە سەر قەرز</span>
                  <span><Money value={creditPart} /></span>
                </div>
              )}
              <div class="pay-line">
                <span>بە کاش</span>
                <span><Money value={cashPart} /></span>
              </div>
              {cashPart > 0 && (
                <div class="pay-line">
                  <span>وەرگیرا</span>
                  <span><Money value={effectiveReceived} /></span>
                </div>
              )}
              {cashPart > 0 && (
                <div class={`pay-change ${change < 0 ? 'short' : ''}`}>
                  <span>{change < 0 ? 'کەمە' : 'باقی بۆ کڕیار'}</span>
                  <span class="figure">
                    <bdi class="num">{formatNumber(Math.abs(change))}</bdi>
                    <span class="cur">د.ع</span>
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div class="pay-entry">
          {mode === 'credit' &&
            (customer ? (
              <div class="pay-customer">
                <div class="row" style={{ gap: 12 }}>
                  <Avatar name={customer.name} color="var(--blue)" size={46} />
                  <div class="grow" style={{ minWidth: 0 }}>
                    <div class="pay-customer-name">{customer.name}</div>
                    <div class="hint num">{customer.phone}</div>
                  </div>
                  <button class="btn sm soft" onClick={() => { setCustomer(null); setOverLimit(null); }}>
                    گۆڕین
                  </button>
                </div>
                <CreditMeter balance={customer.balance} adding={creditPart} limit={customer.limit} warnAt={s.debt.warnPercent / 100} />
                <div class="credit-facts">
                  <div>
                    <span>قەرزی ئێستا</span>
                    <b><Money value={customer.balance} /></b>
                  </div>
                  <div>
                    <span>سنوور</span>
                    <b><Money value={customer.limit} /></b>
                  </div>
                  <div>
                    <span>ماوە</span>
                    <b class={remaining === 0 ? 'danger-text' : 'success-text'}><Money value={remaining} /></b>
                  </div>
                </div>
                {customer.frozen && (
                  <div class="banner bad" style={{ borderRadius: 12 }}>
                    <CircleAlert size={18} /> هەژماری ئەم کڕیارە ڕاگیراوە
                  </div>
                )}
                {!customer.frozen && usage >= s.debt.warnPercent / 100 && usage <= 1 && (
                  <div class="banner warn" style={{ borderRadius: 12 }}>
                    <CircleAlert size={18} /> قەرزی ئەم کڕیارە نزیکی سنوورە
                  </div>
                )}
                {total > remaining && !overLimit && (
                  <div class="col" style={{ gap: 8 }}>
                    <div class="hint">
                      {remaining > 0 ? (
                        <>
                          <Money value={remaining} /> دەچێتە سەر قەرز و <Money value={total - remaining} /> بە کاش دەدرێت.
                        </>
                      ) : (
                        'سنووری قەرز تەواو بووە: هەمووی بە کاش دەدرێت.'
                      )}
                    </div>
                    <button class="btn sm soft" onClick={() => void approveOverLimit()}>
                      <ShieldCheck size={16} /> ڕێگەپێدانی بەڕێوەبەر بۆ زیاتر لە سنوور
                    </button>
                  </div>
                )}
                {overLimit && (
                  <div class="badge orange">
                    <ShieldCheck size={14} /> {overLimit.byName} ڕێگەی دا
                  </div>
                )}
              </div>
            ) : (
              <div class="pay-pick">
                <div class="row">
                  <div class="input-wrap grow">
                    <Search size={18} />
                    <input class="input" placeholder="ناو یان ژمارەی مۆبایل، یان کارتەکە سکان بکە" value={search} onInput={(e) => setSearch((e.target as HTMLInputElement).value)} data-autofocus />
                  </div>
                  <button
                    class="btn soft"
                    title="کڕیاری نوێ"
                    onClick={async () => {
                      if (currentUser.value?.role !== 'manager') {
                        try {
                          await requestApproval('customer_create', 'زیادکردنی کڕیاری قەرز');
                        } catch {
                          return;
                        }
                      }
                      setNewCustomer(true);
                    }}
                  >
                    <UserPlus size={18} /> نوێ
                  </button>
                </div>
                <div class="pay-pick-list">
                  {filtered.length === 0 && <div class="empty" style={{ padding: 20 }}>هیچ کڕیارێک نەدۆزرایەوە</div>}
                  {filtered.map((c) => (
                    <button key={c.id} class="list-item" onClick={() => setCustomer(c)}>
                      <Avatar name={c.name} color="var(--blue)" size={36} />
                      <div class="grow">
                        <b>{c.name}</b>
                        <div class="hint num">{c.phone}</div>
                      </div>
                      <div style={{ textAlign: 'end' }}>
                        <div class="hint">قەرز</div>
                        <b><Money value={c.balance} /></b>
                      </div>
                      {c.frozen && <span class="badge red">ڕاگیراو</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}

          {cashPart > 0 && (mode === 'cash' || customer) && (
            <div class="pay-cash">
              <label class="label">پارەی وەرگیراو</label>
              <MoneyInput value={received} onChange={setReceived} large placeholder={formatNumber(cashPart)} autoFocus={mode === 'cash'} onEnter={() => void complete()} />
              <button
                class="exact-btn"
                disabled={busy}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setReceived(cashPart);
                  void complete(cashPart);
                }}
              >
                <span>ڕێک وەرگیرا</span>
                <Money value={cashPart} />
              </button>
              <div class="cash-btns" onMouseDown={(e) => e.preventDefault()}>
                {quickCashOptions(cashPart)
                  .filter((v) => v !== cashPart)
                  .slice(0, 4)
                  .map((v) => (
                    <button
                      key={v}
                      disabled={busy}
                      onClick={() => {
                        setReceived(v);
                        void complete(v);
                      }}
                    >
                      <bdi class="num">{formatNumber(v)}</bdi>
                    </button>
                  ))}
              </div>
              <div class="hint">ئەم دوگمانە یەکسەر فرۆشتنەکە تەواو دەکەن</div>
              {mode === 'cash' && <NumPad onKey={padKey} />}
            </div>
          )}

          {mode === 'credit' && customer && cashPart === 0 && (
            <div class="pay-note">
              <HandCoins size={22} />
              <span>
                هەمووی دەچێتە سەر قەرزی <b>{customer.name}</b>
              </span>
            </div>
          )}
        </div>
      </div>
      {newCustomer && (
        <CustomerEditor
          customer={null}
          onClose={() => setNewCustomer(false)}
          onSaved={(c) => {
            setNewCustomer(false);
            setCustomers((all) => [...all, c].sort((a, b) => a.name.localeCompare(b.name)));
            setCustomer(c);
            setOverLimit(null);
          }}
        />
      )}
    </Dialog>
  );
}

/** Debt so far, this sale, and what is left, against the customer's limit. */
function CreditMeter({ balance, adding, limit, warnAt }: { balance: number; adding: number; limit: number; warnAt: number }) {
  if (limit <= 0) return null;
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / limit) * 100))}%`;
  const after = balance + adding;
  const tone = after > limit ? 'bad' : after >= limit * warnAt ? 'warn' : 'ok';
  return (
    <div class={`credit-meter ${tone}`} role="img" aria-label={`قەرز دوای ئەم فرۆشتنە: ${formatNumber(after)} لە ${formatNumber(limit)}`}>
      <div class="credit-meter-bar">
        <span class="was" style={{ width: pct(balance) }} />
        <span class="now" style={{ width: pct(Math.min(adding, Math.max(0, limit - balance))) }} />
      </div>
      <div class="credit-meter-text">
        دوای ئەم فرۆشتنە: <Money value={after} /> لە <Money value={limit} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Line

export function LineDialog({ line, onClose, onRemove }: { line: CartLine; onClose: () => void; onRemove: (l: CartLine) => void }) {
  const current = cart.value.find((l) => l.key === line.key) ?? line;
  const [qtyText, setQtyText] = useState(formatQty(current.qtyMilli));
  const [price, setPrice] = useState<number | null>(current.unitPrice);
  const qtyMilli = parseQtyToMilli(qtyText);

  async function save() {
    if (!qtyMilli || qtyMilli <= 0) {
      toast('بڕ هەڵەیە', 'error');
      return;
    }
    if (current.unit === 'pc' && qtyMilli % 1000 !== 0) {
      toast('ژمارەی دانە دەبێت ژمارەی تەواو بێت', 'error');
      return;
    }
    if (price !== null && price !== current.unitPrice) {
      try {
        const a = await requirePermission('changePriceAtSale', 'گۆڕینی نرخ');
        if (a) cartApprovals.value = [...cartApprovals.value, a];
        setLinePrice(current.key, price);
      } catch {
        return;
      }
    }
    setLineQty(current.key, qtyMilli);
    onClose();
  }

  return (
    <Dialog
      title={current.name}
      icon={<Tag size={22} color="var(--blue)" />}
      onClose={onClose}
      footer={
        <>
          <button
            class="btn danger"
            onClick={() => {
              onClose();
              onRemove(current);
            }}
          >
            <Trash2 size={18} /> لابردن
          </button>
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
          <button class="btn blue" onClick={() => void save()}>
            پاشەکەوت
          </button>
        </>
      }
    >
      <div class="grid-2">
        <div class="col">
          <Field label={current.unit === 'kg' ? 'کێش (کیلۆ)' : 'ژمارە'}>
            <input class="input lg num" dir="ltr" inputMode="decimal" value={qtyText} onInput={(e) => setQtyText((e.target as HTMLInputElement).value)} data-autofocus />
          </Field>
          <Field label={current.unit === 'kg' ? 'نرخی کیلۆیەک' : 'نرخی دانەیەک'} hint={has('changePriceAtSale') ? undefined : 'گۆڕینی نرخ ڕێگەپێدانی بەڕێوەبەری دەوێت'}>
            <MoneyInput value={price} onChange={setPrice} />
          </Field>
          <div class="card card-pad" style={{ padding: 12 }}>
            <div class="hint">کۆی دێڕ</div>
            <b style={{ fontSize: 22 }}>
              <Money value={qtyMilli && price !== null ? totalFor(price, qtyMilli, current.unit) : 0} />
            </b>
          </div>
        </div>
        <NumPad decimal={current.unit === 'kg'} extra="00" onKey={(k) => setQtyText((t) => applyPadKey(t, k, 8))} />
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Discount

export function DiscountDialog({ onClose }: { onClose: () => void }) {
  const subtotal = cartSubtotal.value;
  const [kind, setKind] = useState<'amount' | 'percent'>('amount');
  const [amount, setAmount] = useState<number | null>(cartDiscount.value || null);
  const [percent, setPercent] = useState('');
  const pct = Number(toLatinDigits(percent)) || 0;
  const value = kind === 'amount' ? (amount ?? 0) : Math.round((subtotal * pct) / 100);
  const user = currentUser.value!;
  const max = user.role === 'manager' ? 100 : has('discount') ? user.maxDiscountPercent : 0;
  const pctOfTotal = subtotal > 0 ? (value / subtotal) * 100 : 0;

  async function apply() {
    if (value < 0 || value > subtotal) {
      toast('بڕی داشکاندن هەڵەیە', 'error');
      return;
    }
    if (value > 0 && pctOfTotal > max + 1e-9) {
      try {
        const a = await requestApproval('discount', `داشکاندنی ${formatNumber(value)} د.ع`);
        if (a) cartApprovals.value = [...cartApprovals.value, a];
      } catch {
        return;
      }
    }
    cartDiscount.value = value;
    onClose();
  }

  return (
    <Dialog
      title="داشکاندن"
      size="narrow"
      onClose={onClose}
      footer={
        <>
          {cartDiscount.value > 0 && (
            <button class="btn soft" onClick={() => { cartDiscount.value = 0; onClose(); }}>
              لابردنی داشکاندن
            </button>
          )}
          <div class="grow" />
          <button class="btn blue" onClick={() => void apply()}>
            جێبەجێکردن
          </button>
        </>
      }
    >
      <div class="col" style={{ gap: 12 }}>
        <Segmented value={kind} onChange={setKind} options={[{ value: 'amount', label: 'بڕی پارە' }, { value: 'percent', label: 'ڕێژە ٪' }]} />
        {kind === 'amount' ? (
          <MoneyInput value={amount} onChange={setAmount} large autoFocus onEnter={() => void apply()} />
        ) : (
          <div class="input-wrap">
            <input class="input lg num" dir="ltr" inputMode="decimal" value={percent} onInput={(e) => setPercent((e.target as HTMLInputElement).value)} data-autofocus />
            <span class="input-suffix">٪</span>
          </div>
        )}
        <div class="pay-line">
          <span>کۆی پێش داشکاندن</span>
          <Money value={subtotal} />
        </div>
        <div class="pay-line big">
          <span>کۆی دوای داشکاندن</span>
          <Money value={Math.max(0, subtotal - value)} />
        </div>
        {max < 100 && <div class="hint">سنووری داشکاندنی تۆ {max}٪ە. زیاتر لەوە ڕێگەپێدانی بەڕێوەبەری دەوێت.</div>}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Open price item

export function OpenPriceDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState<number | null>(null);

  async function add() {
    if (!amount || amount <= 0) {
      toast('نرخ بنووسە', 'error');
      return;
    }
    try {
      const a = await requirePermission('openPrice', 'فرۆشتنی کاڵای گشتی');
      if (a) cartApprovals.value = [...cartApprovals.value, a];
      addOpenPrice(name, amount);
      sounds.beep();
      onClose();
    } catch {
      /* cancelled */
    }
  }

  return (
    <Dialog
      title="کاڵای گشتی"
      icon={<PackagePlus size={22} color="var(--orange)" />}
      size="narrow"
      onClose={onClose}
      footer={
        <button class="btn primary block" onClick={() => void add()}>
          زیادکردن بۆ سەبەتە
        </button>
      }
    >
      <div class="col" style={{ gap: 12 }}>
        <p class="muted" style={{ margin: 0 }}>
          بۆ کاڵایەک کە لە سیستەمدا نییە. لە ڕاپۆرتدا بە جیا دیار دەبێت.
        </p>
        <Field label="ناو" hint="ئارەزوومەندانە">
          <input class="input" value={name} placeholder="کاڵای گشتی" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </Field>
        <Field label="نرخ">
          <MoneyInput value={amount} onChange={setAmount} large autoFocus onEnter={() => void add()} />
        </Field>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Unknown barcode

export function UnknownBarcodeDialog({ code, onClose, onAdded }: { code: string; onClose: () => void; onAdded: (p: Product, b: Barcode | null) => void }) {
  const [adding, setAdding] = useState(false);

  async function startAdd() {
    try {
      await requirePermission('addProduct', 'زیادکردنی کاڵای نوێ');
      setAdding(true);
    } catch {
      /* cancelled */
    }
  }

  if (adding) {
    return (
      <ProductEditor
        initialBarcode={code}
        onClose={onClose}
        onSaved={async (p) => {
          await refreshProducts([p.id]);
          const b = await db.barcodes.get(code);
          onAdded(p, b ?? null);
        }}
      />
    );
  }

  return (
    <Dialog
      title="بارکۆدی نەناسراو"
      icon={<CircleAlert size={24} color="var(--danger)" />}
      size="narrow"
      onClose={onClose}
      footer={
        <>
          <button class="btn soft" onClick={onClose}>
            داخستن
          </button>
          <button class="btn primary" data-autofocus onClick={() => void startAdd()}>
            <PackagePlus size={18} /> زیادکردنی ئەم کاڵایە
          </button>
        </>
      }
    >
      <p>ئەم بارکۆدە لە سیستەمدا نییە:</p>
      <div class="recovery-key" style={{ fontSize: 24 }}>
        {code}
      </div>
      <p class="hint">کاڵاکە زیاد بکە، ناو و نرخەکەی بنووسە، و یەکسەر دەچێتە سەبەتەکەوە.</p>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Weight

export function WeightDialog({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: (milli: number) => void }) {
  const [by, setBy] = useState<'weight' | 'amount'>('weight');
  const [kg, setKg] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const step = settings.value.sale.kgRoundStep;
  const fromAmount = amount && product.price > 0 ? Math.round((amount * 1000) / product.price) : null;
  const milli = by === 'weight' ? parseQtyToMilli(kg) : fromAmount;
  const total = milli ? (step > 0 ? roundToStep(lineTotal(product.price, milli), step) : lineTotal(product.price, milli)) : 0;

  function submit() {
    if (!milli || milli <= 0) {
      toast('کێش هەڵەیە', 'error');
      return;
    }
    onDone(milli);
  }

  return (
    <Dialog
      title={product.name}
      icon={<Scale size={22} color="var(--blue)" />}
      onClose={onClose}
      footer={
        <button class="btn primary block lg" onClick={submit}>
          زیادکردن <span class="btn-amount"><Money value={total} /></span>
        </button>
      }
    >
      <div class="grid-2">
        <div class="col" style={{ gap: 12 }}>
          <div class="muted">
            نرخی کیلۆیەک: <b><Money value={product.price} /></b>
          </div>
          <Segmented value={by} onChange={setBy} options={[{ value: 'weight', label: 'بە کێش' }, { value: 'amount', label: 'بە بڕی پارە' }]} />
          {by === 'weight' ? (
            <div class="input-wrap">
              <input class="input lg num" dir="ltr" inputMode="decimal" placeholder="0.000" value={kg} onInput={(e) => setKg((e.target as HTMLInputElement).value)} onKeyDown={(e) => e.key === 'Enter' && submit()} data-autofocus />
              <span class="input-suffix">کیلۆ</span>
            </div>
          ) : (
            <MoneyInput value={amount} onChange={setAmount} large autoFocus onEnter={submit} />
          )}
          {milli ? (
            <div class="card card-pad" style={{ padding: 12 }}>
              <Qty milli={milli} unit="kg" /> = <b><Money value={total} /></b>
            </div>
          ) : null}
        </div>
        {by === 'weight' ? <NumPad decimal onKey={(k) => setKg((t) => applyPadKey(t, k, 8))} /> : <NumPad onKey={(k) => setAmount((a) => { const n = applyPadKey(a ? String(a) : '', k, 9); return n ? Number(n) : null; })} />}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Held carts

export function HeldDialog({ onClose }: { onClose: () => void }) {
  const [held, setHeld] = useState<HeldCart[]>([]);
  useEffect(() => {
    void db.held.orderBy('createdAt').reverse().toArray().then(setHeld);
  }, []);

  async function resume(h: HeldCart) {
    if (cart.value.length > 0) {
      const ok = await confirmAction('سەبەتەی ئێستا', 'سەبەتەی ئێستا هەڵدەگیرێت و ئەم سەبەتەیە دەکرێتەوە.', { confirmLabel: 'باشە' });
      if (!ok) return;
      await holdCartOp(cart.value, currentUser.value!);
    }
    await dropHeld(h.id);
    replaceCart(h.lines);
    onClose();
  }

  async function discard(h: HeldCart) {
    if (!(await confirmAction('سڕینەوە', 'ئەم سەبەتە هەڵگیراوە بسڕدرێتەوە؟', { danger: true, confirmLabel: 'سڕینەوە' }))) return;
    await dropHeld(h.id);
    setHeld((x) => x.filter((y) => y.id !== h.id));
  }

  return (
    <Dialog title="سەبەتە هەڵگیراوەکان" onClose={onClose}>
      {held.length === 0 ? (
        <div class="empty">هیچ سەبەتەیەک هەڵنەگیراوە</div>
      ) : (
        <div class="card">
          {held.map((h) => (
            <div key={h.id} class="list-item">
              <div class="grow">
                <b>
                  <Money value={h.lines.reduce((s, l) => s + l.total, 0)} /> <span class="muted">(<Num>{h.lines.length}</Num> کاڵا)</span>
                </b>
                <div class="hint">
                  {h.userName}، <Num>{formatTime12(h.createdAt)}</Num>
                </div>
                <div class="hint">{h.lines.slice(0, 3).map((l) => l.name).join('، ')}
                </div>
              </div>
              <button class="btn sm ghost" onClick={() => void discard(h)} aria-label="سڕینەوە">
                <Trash2 size={18} />
              </button>
              <button class="btn sm blue" onClick={() => void resume(h)}>
                کردنەوە
              </button>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Price check

export function PriceCheckDialog({ product, code, onClose }: { product: Product | null; code: string; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 8000);
    return () => clearTimeout(t);
  }, []);
  return (
    <Dialog title="پشکنینی نرخ" icon={<Tag size={22} color="var(--orange)" />} size="narrow" onClose={onClose} closeOnBackdrop>
      {product ? (
        <div style={{ textAlign: 'center' }} class="col">
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <ProductBadge product={product} size={64} />
          </div>
          <h2 style={{ margin: '6px 0 0' }}>{product.name}</h2>
          <div class="pay-total" style={{ color: 'var(--orange)' }}>
            <Money value={product.price} />
            {product.unit === 'kg' && <span style={{ fontSize: 18 }}> / کیلۆ</span>}
          </div>
          <div class="muted">
            کۆگا: {product.stockTracked ? <Qty milli={product.stockMilli} unit={product.unit} /> : 'نەژمێردراو'}
          </div>
        </div>
      ) : (
        <div class="empty">
          <CircleAlert size={40} />
          <b>ئەم بارکۆدە نەناسراوە</b>
          <div class="num">{code}</div>
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Quick switch user

export function QuickSwitchDialog({ onClose }: { onClose: () => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [sel, setSel] = useState<User | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const me = currentUser.value!;
  const ref = useRef(sel);
  ref.current = sel;

  useEffect(() => {
    void db.users.toArray().then((all) => setUsers(all.filter((u) => u.active && u.id !== me.id)));
  }, []);

  async function submit(pin: string) {
    const u = ref.current;
    if (!u) return;
    const wait = lockRemainingMs(u.id);
    if (wait > 0) return setErr(`چاوەڕێ بکە ${Math.ceil(wait / 1000)} چرکە`);
    setBusy(true);
    try {
      if (u.role === 'manager') {
        if (!(await verifyUserPin(u, pin))) {
          sounds.error();
          return setErr('PIN هەڵەیە');
        }
        stepIn(u);
        toast(`${u.name} هاتە ناوەوە. بۆ گەڕانەوە دوگمەی «گەڕانەوە» لە سەرەوە دابگرە`, 'success', 4000);
      } else {
        if (!(await login(u, pin))) {
          sounds.error();
          return setErr('PIN هەڵەیە');
        }
      }
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="گۆڕینی بەکارهێنەر" icon={<UserRound size={22} />} size="narrow" onClose={onClose}>
      <div class="row wrap" style={{ justifyContent: 'center', marginBottom: 12 }}>
        {users.map((u) => (
          <button key={u.id} class={`btn ${sel?.id === u.id ? 'blue' : 'soft'}`} onClick={() => { setSel(u); setErr(null); }}>
            <Avatar name={u.name} color={u.color} size={26} /> {u.name}
          </button>
        ))}
        {users.length === 0 && <div class="muted">هیچ بەکارهێنەرێکی تر نییە</div>}
      </div>
      {sel && (
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <PinEntry key={sel.id} onSubmit={(p) => void submit(p)} busy={busy} error={err} />
        </div>
      )}
      {sel?.role === 'manager' && <p class="hint" style={{ textAlign: 'center' }}>بەڕێوەبەر دەچێتە ناوەوە و شەفتی {me.name} دانابخرێت.</p>}
    </Dialog>
  );
}
