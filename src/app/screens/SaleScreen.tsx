import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { memo } from 'preact/compat';
import {
  BadgePercent,
  Banknote,
  Camera,
  HandCoins,
  Minus,
  PackagePlus,
  PauseCircle,
  Plus,
  Scale,
  ScanBarcode,
  Tag,
  Trash2,
  UserRound,
  ListRestart,
  Wallet,
} from 'lucide-preact';
import { checkBarcode, parseCustomerCard } from '../../core/barcode';
import { formatNumber, formatQty, parseQtyToMilli } from '../../core/money';
import { toLatinDigits } from '../../core/text';
import { db } from '../../db/db';
import type { CartLine, Product, Sale } from '../../db/types';
import { logClearedCart, logRemovedLine } from '../../db/sales';
import { holdCart as holdCartOp } from '../../db/held';
import { openShift as openShiftOp } from '../../db/shifts';
import { scanner } from '../../services/scanner';
import { sounds } from '../../services/sound';
import { actor, refreshShift, requirePermission } from '../session';
import { currentUser, openShift, settings, toast, errorMessage, confirmAction } from '../state';
import { categoryOf, getProduct, lookupBarcode, searchProducts, catalogVersion } from '../catalog';
import {
  addToCart,
  cart,
  cartApprovals,
  cartCount,
  cartDiscount,
  cartSubtotal,
  cartTotal,
  clearCart,
  inCartMilli,
  lastAddedKey,
  pendingMultiplier,
  removeLine,
  setLineQty,
} from '../cart';
import { ProductBadge } from '../components/ProductBadge';
import { QuickPanel } from './QuickPanel';

const OPEN_PRICE_BADGE = { color: '#687290', categoryId: null, image: null, icon: null };
import { dialogOpen, Money, MoneyInput, Num, Qty } from '../components/ui';
import {
  DiscountDialog,
  HeldDialog,
  LineDialog,
  OpenPriceDialog,
  PayDialog,
  PriceCheckDialog,
  QuickSwitchDialog,
  UnknownBarcodeDialog,
  WeightDialog,
} from './SaleDialogs';
import { printReceipt } from '../../services/print';
import { CameraScanDialog } from '../components/CameraScan';
import { navigate } from '../router';

type DialogState =
  | { kind: 'pay'; credit: boolean }
  | { kind: 'line'; line: CartLine }
  | { kind: 'discount' }
  | { kind: 'open-price' }
  | { kind: 'unknown'; code: string }
  | { kind: 'weight'; product: Product }
  | { kind: 'held' }
  | { kind: 'price'; product: Product | null; code: string }
  | { kind: 'switch' }
  | null;

export function SaleScreen() {
  const shift = openShift.value;
  if (!shift) return <ShiftGate />;
  return <SaleView />;
}

function ShiftGate() {
  const [cash, setCash] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    try {
      await openShiftOp(cash ?? 0, actor(), settings.value.schedule);
      await refreshShift();
      toast('شەفت کرایەوە، فرۆشتنێکی باش', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class="page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div class="card card-pad" style={{ width: 'min(480px, 100%)', textAlign: 'center', padding: 30 }}>
        <div class="stat-icon" style={{ background: 'var(--orange-soft)', color: 'var(--orange)', width: 64, height: 64, borderRadius: 18, margin: '0 auto 10px' }}>
          <Wallet size={32} />
        </div>
        <h2 style={{ margin: '4px 0' }}>دەستپێکردنی شەفت</h2>
        <p class="muted">بۆ فرۆشتن، سەرەتا شەفتێک بکەرەوە. پارەی ناو چەکمەجەکە بژمێرە و بینووسە.</p>
        <div style={{ textAlign: 'start', margin: '18px 0' }}>
          <label class="label">پارەی ناو چەکمەجە</label>
          <MoneyInput value={cash} onChange={setCash} large autoFocus placeholder="0" onEnter={() => void open()} />
        </div>
        <button class="btn primary lg block" disabled={busy} onClick={() => void open()}>
          کردنەوەی شەفت
        </button>
      </div>
    </div>
  );
}

function SaleView() {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [activeResult, setActiveResult] = useState(0);
  const [priceMode, setPriceMode] = useState(false);
  const [done, setDone] = useState<Sale | null>(null);
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<DialogState>(null);
  /** The text the search results on screen were found for. */
  const resultsFor = useRef('');
  dialogRef.current = dialog;
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  catalogVersion.value; // re-render when products change
  const user = currentUser.value!;
  const lines = cart.value;
  // The tile panel is drawn only when its own inputs change, not on every key
  // typed in the search field or every cart change.
  const pickRef = useRef<(p: Product) => void>(() => undefined);
  const cartEmpty = lines.length === 0;
  const panel = useMemo(() => <QuickPanel onPick={(p) => pickRef.current(p)} cartEmpty={cartEmpty} />, [cartEmpty]);
  pickRef.current = (p) => addProduct(p, null);
  // Each cart row is drawn again only when its own line changes (memo), so a
  // long cart stays quick to scan into.
  const latestKey = lastAddedKey.value ?? lines[0]?.key;
  const rowActions = useRef<RowActions>({
    open: (l) => setDialog({ kind: 'line', line: l }),
    remove: (l) => void askRemove(l),
  }).current;

  const heldCount = useHeldCount(dialog);

  function flash(key: string) {
    setFlashKey(key);
    setTimeout(() => setFlashKey((k) => (k === key ? null : k)), 450);
  }

  function dismissDone() {
    if (doneTimer.current) clearTimeout(doneTimer.current);
    setDone(null);
  }

  function addProduct(product: Product, barcode: Parameters<typeof addToCart>[1]) {
    if (!product.active) {
      sounds.error();
      toast(`«${product.name}» ڕاگیراوە و نافرۆشرێت`, 'error');
      return;
    }
    if (product.unit === 'kg' && (!barcode || barcode.packSize === 1)) {
      setDialog({ kind: 'weight', product });
      return;
    }
    const before = inCartMilli(product.id);
    const line = addToCart(product, barcode);
    sounds.beep();
    flash(line.key);
    // Warn once, at the moment the cart goes past the recorded stock.
    const after = inCartMilli(product.id);
    if (product.stockTracked && before <= product.stockMilli && after > product.stockMilli) {
      toast(
        product.stockMilli <= 0
          ? `ئاگاداری: کۆگای «${product.name}» لە سیستەمدا نەماوە`
          : `ئاگاداری: لە سیستەمدا تەنها ${formatQty(product.stockMilli)} ${product.unit === 'kg' ? 'کیلۆ' : 'دانە'}ی «${product.name}» ماوە`,
        'warning',
      );
    }
  }

  function handleCode(code: string, priceCheck = priceMode) {
    if (done) dismissDone();
    if (parseCustomerCard(code)) {
      toast('ئەمە کارتی کڕیارە. لە کاتی پارەداندا سکانی بکە', 'info');
      return;
    }
    const hit = lookupBarcode(code);
    const receipt = /^S(\d{1,9})$/i.exec(code);
    if (!hit && receipt) {
      // A receipt barcode: open that sale (for a return or a reprint).
      navigate(`/history?sale=${receipt[1]}`);
      return;
    }
    if (priceCheck) {
      setPriceMode(false);
      setDialog({ kind: 'price', product: hit?.product ?? null, code });
      if (hit) sounds.beep();
      else sounds.error();
      return;
    }
    if (hit) {
      addProduct(hit.product, hit.barcode);
      return;
    }
    // Not in the system yet: whatever was scanned, offer to add it.
    const check = checkBarcode(code);
    if (!check.ok) {
      sounds.error();
      toast('ئەم بارکۆدە نەخوێندرایەوە، دووبارە سکانی بکە', 'error');
      return;
    }
    sounds.error();
    setDialog({ kind: 'unknown', code: check.code });
  }

  // Scanner: every scan is taken. A window that only shows something (an
  // unknown barcode, a price, a cart line, held carts) gives way to the next
  // scan; one with something half done says so out loud instead of staying
  // silent.
  useEffect(() => {
    return scanner.push((code) => {
      const open = dialogRef.current;
      if (open) {
        if (open.kind === 'unknown' || open.kind === 'price' || open.kind === 'line' || open.kind === 'held') {
          dialogRef.current = null;
          setDialog(null);
          handleCode(code, open.kind === 'price');
          return true;
        }
        sounds.error();
        toast('سەرەتا ئەم پەنجەرەیە تەواو بکە یان دایبخە، پاشان سکان بکە', 'warning', 3500);
        return true;
      }
      handleCode(code);
      return true;
    });
  });

  // Keys reach the system only while its window has the focus: say so on screen
  // when it does not (after startup, or after another window was used).
  const [windowFocused, setWindowFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const on = () => setWindowFocused(true);
    const off = () => setWindowFocused(false);
    window.addEventListener('focus', on);
    window.addEventListener('blur', off);
    const poll = setInterval(() => setWindowFocused(document.hasFocus()), 2000);
    return () => {
      window.removeEventListener('focus', on);
      window.removeEventListener('blur', off);
      clearInterval(poll);
    };
  }, []);

  // Search as you type, a moment after the last key (a slow laptop then
  // searches once per word, not once per letter).
  useEffect(() => {
    const q = query.trim();
    if (!q || /^\d+(\.\d+)?\*$/.test(toLatinDigits(q))) {
      setResults((r) => (r.length ? [] : r));
      return;
    }
    const t = setTimeout(() => {
      resultsFor.current = toLatinDigits(q);
      setResults(searchProducts(q, 8));
      setActiveResult(0);
    }, 90);
    return () => clearTimeout(t);
  }, [query, catalogVersion.value]);

  async function askRemove(line: CartLine) {
    try {
      const approval = await requirePermission('removeLine', 'لابردنی کاڵا لە سەبەتە');
      removeLine(line.key);
      await logRemovedLine(actor(), openShift.value?.id ?? null, line, approval);
    } catch {
      /* cancelled */
    }
  }

  async function askClear() {
    if (lines.length === 0) return;
    try {
      const approval = await requirePermission('clearCart', 'هەڵوەشاندنەوەی سەبەتە');
      if (!(await confirmAction('هەڵوەشاندنەوەی سەبەتە', `هەموو ${lines.length} دێڕەکە لادەبرێن؟`, { danger: true, confirmLabel: 'هەڵوەشاندنەوە' }))) return;
      await logClearedCart(actor(), openShift.value?.id ?? null, lines, approval);
      clearCart();
      cartApprovals.value = [];
    } catch {
      /* cancelled */
    }
  }

  async function holdCart() {
    if (lines.length === 0) return;
    await holdCartOp(lines, user);
    clearCart();
    cartApprovals.value = [];
    toast('سەبەتەکە هەڵگیرا', 'success');
  }

  function openPay(credit: boolean) {
    if (lines.length === 0) {
      sounds.error();
      return;
    }
    setDialog({ kind: 'pay', credit });
  }

  function onSaleDone(sale: Sale, print: boolean) {
    setDialog(null);
    cartApprovals.value = [];
    sounds.success();
    setDone(sale);
    if (print && settings.value.printing.enabled) void printReceipt(sale).catch((e) => toast(errorMessage(e), 'error'));
    if (doneTimer.current) clearTimeout(doneTimer.current);
    doneTimer.current = setTimeout(() => setDone(null), Math.max(2, settings.value.sale.summarySeconds) * 1000);
    inputRef.current?.focus();
  }

  /**
   * Enter in the scan field. Reads the field itself, not the last drawn state,
   * so a code typed in just before Enter (by hand, or by a scanner too slow to
   * be recognised as one) is never lost.
   */
  function submitInput(fieldValue = query) {
    const raw = toLatinDigits(fieldValue.trim());
    if (!raw) {
      openPay(false);
      return;
    }
    const mult = /^(\d+(?:\.\d+)?)\*$/.exec(raw);
    if (mult) {
      const m = parseQtyToMilli(mult[1]);
      if (m && m > 0) {
        pendingMultiplier.value = m / 1000;
        toast(`کاڵای داهاتوو ${formatQty(m)} جار زیاد دەکرێت`, 'info', 2000);
      }
      setQuery('');
      return;
    }
    // A barcode: straight to the barcode lookup (sell it, or offer to add it).
    // (A whole retail number is always looked up exactly, never as part of
    // another product's barcode.)
    const retail = /^\d+$/.test(raw) && [8, 12, 13, 14].includes(raw.length);
    if (lookupBarcode(raw) || parseCustomerCard(raw) || /^S\d{1,9}$/i.test(raw) || retail || (/^\d{6,}$/.test(raw) && searchProducts(raw, 2).length === 0)) {
      handleCode(raw);
      setQuery('');
      return;
    }
    // A name (or part of a barcode): the highlighted result, searched now if the
    // list on screen is not for exactly this text yet.
    const list = resultsFor.current === raw ? results : searchProducts(raw, 8);
    if (list.length > 0) {
      addProduct(list[resultsFor.current === raw ? activeResult : 0] ?? list[0], null);
      setQuery('');
      return;
    }
    handleCode(raw);
    setQuery('');
  }

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialogRef.current || dialogOpen() || e.defaultPrevented) return;
      const inScan = e.target === inputRef.current;
      const inOther = !inScan && (e.target as HTMLElement)?.tagName === 'INPUT';
      if (inOther) return;
      switch (e.key) {
        case 'F2':
          e.preventDefault();
          inputRef.current?.focus();
          break;
        case 'F3':
          e.preventDefault();
          setPriceMode((v) => !v);
          break;
        case 'F4':
          e.preventDefault();
          void holdCart();
          break;
        case 'F5':
          e.preventDefault();
          setDialog({ kind: 'held' });
          break;
        case 'F8':
          e.preventDefault();
          openPay(true);
          break;
        case 'F9':
          e.preventDefault();
          setDialog({ kind: 'switch' });
          break;
        case 'F12':
          e.preventDefault();
          openPay(false);
          break;
        case 'Escape':
          if (done) dismissDone();
          setQuery('');
          setPriceMode(false);
          break;
        case 'Delete':
          if (!inScan || query === '') {
            const last = cart.value.find((l) => l.key === lastAddedKey.value) ?? cart.value[0];
            if (last) {
              e.preventDefault();
              void askRemove(last);
            }
          }
          break;
        case '+':
        case '-': {
          if (inScan && query !== '') return;
          const last = cart.value.find((l) => l.key === lastAddedKey.value) ?? cart.value[0];
          if (!last || last.unit === 'kg') return;
          e.preventDefault();
          const q = last.qtyMilli + (e.key === '+' ? 1000 : -1000);
          if (q <= 0) void askRemove(last);
          else setLineQty(last.key, q);
          break;
        }
        default:
          if (!inScan && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && /\S/.test(e.key)) {
            // Typing anywhere goes to the search box.
            inputRef.current?.focus();
          }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);


  return (
    <div class="sale">
      <section class="sale-cart" aria-label="سەبەتە">
        <div class="sale-input">
          {!windowFocused && (
            <button type="button" class="focus-hint" onClick={() => inputRef.current?.focus()}>
              <ScanBarcode size={18} /> سکانەر ناگاتە سیستەمەکە: یەکجار پەنجە لێرە بدە
            </button>
          )}
          <div class="scan-box">
            {priceMode ? <Tag size={22} color="var(--orange)" /> : <ScanBarcode size={22} />}
            <input
              ref={inputRef}
              class="input"
              value={query}
              placeholder={priceMode ? 'پشکنینی نرخ: کاڵاکە سکان بکە…' : 'بارکۆد سکان بکە یان ناوی کاڵا بنووسە…'}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitInput((e.currentTarget as HTMLInputElement).value);
                } else if (e.key === 'ArrowDown' && results.length) {
                  e.preventDefault();
                  setActiveResult((i) => Math.min(i + 1, results.length - 1));
                } else if (e.key === 'ArrowUp' && results.length) {
                  e.preventDefault();
                  setActiveResult((i) => Math.max(i - 1, 0));
                }
              }}
              aria-label="سکان یان گەڕان"
            />
            <span class="scan-hint">
              {pendingMultiplier.value ? (
                <span class="badge orange">× <Num>{pendingMultiplier.value}</Num></span>
              ) : (
                <span class="kbd">F2</span>
              )}
            </span>
            {results.length > 0 && (
              <div class="card" style={{ position: 'absolute', top: 62, insetInline: 0, zIndex: 20, boxShadow: 'var(--shadow-lg)', maxHeight: 420, overflowY: 'auto' }}>
                {results.map((p, i) => (
                  <button
                    key={p.id}
                    class="list-item"
                    style={i === activeResult ? { background: 'var(--blue-soft)' } : undefined}
                    onMouseEnter={() => setActiveResult(i)}
                    onClick={() => {
                      addProduct(p, null);
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                  >
                    <ProductBadge product={p} />
                    <div class="grow">
                      <div style={{ fontWeight: 700 }}>{p.name}</div>
                      <div class="hint">
                        {p.stockTracked ? (
                          <>
                            کۆگا: <Qty milli={p.stockMilli} unit={p.unit} />
                          </>
                        ) : (
                          categoryOf(p.categoryId)?.name ?? ''
                        )}
                      </div>
                    </div>
                    <b>
                      <Money value={p.price} />
                      {p.unit === 'kg' && <span class="hint"> / کیلۆ</span>}
                    </b>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button class="btn icon soft" title="سکان بە کامێرا" aria-label="سکان بە کامێرا" onClick={() => setCamera(true)}>
            <Camera size={20} />
          </button>
          <button class={`btn icon ${priceMode ? 'primary' : 'soft'}`} title="پشکنینی نرخ (F3)" onClick={() => setPriceMode((v) => !v)}>
            <Tag size={20} />
          </button>
          <button class="btn icon soft" title="گۆڕینی بەکارهێنەر (F9)" onClick={() => setDialog({ kind: 'switch' })}>
            <UserRound size={20} />
          </button>
        </div>

        <div class="cart-lines">
          {lines.length === 0 ? (
            <div class="cart-empty">
              <img class="cart-empty-logo" src="./icons/logo-360.webp" alt="" />
              <div class="cart-empty-title">ئامادەیە بۆ کڕیاری داهاتوو</div>
              <div class="cart-empty-text">بارکۆد سکان بکە، ناوی کاڵا بنووسە، یان لە دوگمە خێراکان هەڵبژێرە</div>
            </div>
          ) : (
            lines.map((l) => (
              <CartRow key={l.key} line={l} product={l.productId ? getProduct(l.productId) : undefined} latest={l.key === latestKey} flash={flashKey === l.key} actions={rowActions} />
            ))
          )}
        </div>

        <div class="cart-foot">
          <button class="btn sm soft" onClick={() => void holdCart()} disabled={lines.length === 0}>
            <PauseCircle size={18} /> هەڵگرتن <span class="kbd">F4</span>
          </button>
          <button class="btn sm soft" onClick={() => setDialog({ kind: 'held' })}>
            <ListRestart size={18} /> هەڵگیراوەکان {heldCount > 0 && <span class="badge orange">{heldCount}</span>}
            <span class="kbd">F5</span>
          </button>
          <button class="btn sm soft" onClick={() => setDialog({ kind: 'open-price' })}>
            <PackagePlus size={18} /> کاڵای گشتی
          </button>
          <button class="btn sm soft" onClick={() => setDialog({ kind: 'discount' })} disabled={lines.length === 0}>
            <BadgePercent size={18} /> داشکاندن
          </button>
          <div class="grow" />
          <button class="btn sm ghost danger-text" onClick={() => void askClear()} disabled={lines.length === 0}>
            <Trash2 size={18} /> هەڵوەشاندنەوە
          </button>
        </div>
      </section>

      <section class="sale-side" aria-label="کۆی گشتی و دوگمە خێراکان">
        <div class="storefront">
          <div class="total-panel sign">
            <div class="sign-top">
              <span class="sign-label">کۆی گشتی</span>
              <span class="sign-count">
                <Num>{formatQty(Math.round(cartCount.value * 1000))}</Num> کاڵا
              </span>
            </div>
            <div class="sign-amount figure tick" key={cartTotal.value}>
              <bdi class="num">{formatNumber(cartTotal.value)}</bdi>
              <span class="cur">د.ع</span>
            </div>
            {cartDiscount.value > 0 && (
              <div class="sign-sub">
                <BadgePercent size={16} /> داشکاندنی <Money value={cartDiscount.value} /> لە <Money value={cartSubtotal.value} />
              </div>
            )}
          </div>
          <div class="awning-wrap" aria-hidden="true">
            <div class="awning" />
          </div>
        </div>
        <div class="pay-btn row">
          <button class="btn primary xl grow" onClick={() => openPay(false)} disabled={lines.length === 0}>
            <Banknote size={30} /> پارەدان <span class="kbd">F12</span>
          </button>
          <button class="btn blue xl credit-btn" onClick={() => openPay(true)} disabled={lines.length === 0} title="فرۆشتن بە قەرز (F8)">
            <HandCoins size={26} /> قەرز <span class="kbd">F8</span>
          </button>
        </div>
        {panel}
      </section>

      {camera && <CameraScanDialog onClose={() => setCamera(false)} />}
      {done && (
        <div class="sale-done" onClick={dismissDone}>
          <div class="done-slip" onClick={(e) => e.stopPropagation()} role="status">
            <div class="slip-sign" aria-hidden="true" />
            <div class="awning-wrap" aria-hidden="true">
              <div class="awning sm" />
            </div>
            <div class="done-body">
              <svg class="done-check" viewBox="0 0 64 64" aria-hidden="true">
                <circle cx="32" cy="32" r="29" />
                <path d="M19 33.5 28 42.5 45.5 23" />
              </svg>
              <div class="done-title">
                فرۆشتنی ژمارە <Num>{done.number}</Num> تەواو بوو
              </div>
              {done.change > 0 ? (
                <div class="done-change">
                  <div class="done-label">باقی بۆ کڕیار</div>
                  <div class="change-amount figure">
                    <bdi class="num">{formatNumber(done.change)}</bdi>
                    <span class="cur">د.ع</span>
                  </div>
                </div>
              ) : (
                <div class="done-change">
                  <div class="change-amount none">باقی نییە</div>
                </div>
              )}
              <div class="done-facts">
                <div>
                  <span>کۆی گشتی</span>
                  <b>
                    <Money value={done.total} />
                  </b>
                </div>
                <div>
                  <span>{done.creditPart > 0 ? `قەرز: ${done.customerName}` : 'وەرگیرا'}</span>
                  <b>
                    <Money value={done.creditPart > 0 ? done.creditPart : done.cashReceived} />
                  </b>
                </div>
              </div>
              <button class="btn blue block lg" onClick={dismissDone}>
                فرۆشتنی نوێ
              </button>
            </div>
            <div class="done-timer" style={{ animationDuration: `${Math.max(2, settings.value.sale.summarySeconds)}s` }} aria-hidden="true" />
          </div>
        </div>
      )}

      {dialog?.kind === 'pay' && <PayDialog credit={dialog.credit} onClose={() => setDialog(null)} onDone={onSaleDone} />}
      {dialog?.kind === 'line' && <LineDialog line={dialog.line} onClose={() => setDialog(null)} onRemove={(l) => void askRemove(l)} />}
      {dialog?.kind === 'discount' && <DiscountDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'open-price' && <OpenPriceDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'unknown' && (
        <UnknownBarcodeDialog
          code={dialog.code}
          onClose={() => setDialog(null)}
          onAdded={(p, b) => {
            setDialog(null);
            addProduct(p, b);
          }}
        />
      )}
      {dialog?.kind === 'weight' && (
        <WeightDialog
          product={dialog.product}
          onClose={() => setDialog(null)}
          onDone={(milli) => {
            const line = addToCart(dialog.product, null, milli);
            sounds.beep();
            flash(line.key);
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'held' && <HeldDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'price' && <PriceCheckDialog product={dialog.product} code={dialog.code} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'switch' && <QuickSwitchDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

interface RowActions {
  open: (line: CartLine) => void;
  remove: (line: CartLine) => void;
}

const CartRow = memo(function CartRow({
  line: l,
  product,
  latest,
  flash,
  actions,
}: {
  line: CartLine;
  product: Product | undefined;
  latest: boolean;
  flash: boolean;
  actions: RowActions;
}) {
  return (
    <div class={`cart-line${latest ? ' latest' : ''}${flash ? ' flash' : ''}`}>
      <ProductBadge product={product ?? OPEN_PRICE_BADGE} size={46} soft />
      <button class="line-main" onClick={() => actions.open(l)}>
        <div class="name">{l.name}</div>
        <div class="meta">
          <Money value={l.unitPrice} />
          {l.unit === 'kg' ? ' / کیلۆ × ' : ' × '}
          <Qty milli={l.qtyMilli} unit={l.unit} />
          {l.originalPrice !== null && <span class="badge yellow" style={{ marginInlineStart: 6 }}>نرخ گۆڕدرا</span>}
        </div>
      </button>
      {l.unit === 'pc' ? (
        <div class="qty-stepper">
          <button
            aria-label="کەمکردنەوە"
            class={l.qtyMilli <= 1000 ? 'remove' : ''}
            onClick={() => (l.qtyMilli <= 1000 ? actions.remove(l) : setLineQty(l.key, l.qtyMilli - 1000))}
          >
            {l.qtyMilli <= 1000 ? <Trash2 size={19} /> : <Minus size={19} />}
          </button>
          <span class="q num" key={l.qtyMilli}>
            {formatQty(l.qtyMilli)}
          </span>
          <button aria-label="زیادکردن" onClick={() => setLineQty(l.key, l.qtyMilli + 1000)}>
            <Plus size={19} />
          </button>
        </div>
      ) : (
        <button class="btn sm soft" onClick={() => actions.open(l)}>
          <Scale size={17} /> <Qty milli={l.qtyMilli} unit="kg" />
        </button>
      )}
      <div class="total">
        <Money value={l.total} currency={false} />
      </div>
    </div>
  );
});

function useHeldCount(dep: unknown): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    void db.held.count().then(setN);
  }, [dep, cart.value.length]);
  return n;
}
