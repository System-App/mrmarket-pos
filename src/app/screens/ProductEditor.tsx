import { useEffect, useState } from 'preact/hooks';
import { Barcode as BarcodeIcon, ImagePlus, PackagePlus, Plus, ScanBarcode, Trash2, Wand2, X } from 'lucide-preact';
import { checkBarcode } from '../../core/barcode';
import { formatQty, parseQtyToMilli } from '../../core/money';
import { addBarcode, createProduct, nextInternalBarcode, removeBarcode, updateProduct, type BarcodeInput } from '../../db/products';
import { setStock } from '../../db/stock';
import type { Barcode, Product, Unit } from '../../db/types';
import { scanner } from '../../services/scanner';
import { sounds } from '../../services/sound';
import { actor, has, requestApproval } from '../session';
import { toast, errorMessage, confirmAction, isManager } from '../state';
import { barcodesOf, categories, refreshProducts, lookupBarcode } from '../catalog';
import { PALETTE, PRODUCT_ICONS, ProductIcon } from '../icons';
import { Dialog, Field, MoneyInput, Segmented, Spinner, Switch } from '../components/ui';
import { ProductBadge } from '../components/ProductBadge';
import { DateInput } from '../components/pickers';
import { isInternalBarcode } from '../../core/barcode';

interface Draft {
  name: string;
  categoryId: string | null;
  unit: Unit;
  price: number | null;
  cost: number | null;
  stock: string;
  minStock: string;
  expiry: string;
  quick: boolean;
  icon: string | null;
  color: string | null;
  image: string | null;
  active: boolean;
}

async function resizeImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 160;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const s = Math.max(size / bitmap.width, size / bitmap.height);
  const w = bitmap.width * s;
  const h = bitmap.height * s;
  ctx.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h);
  return canvas.toDataURL('image/webp', 0.82);
}

export function ProductEditor({
  product,
  initialBarcode,
  onClose,
  onSaved,
}: {
  product?: Product;
  initialBarcode?: string;
  onClose: () => void;
  onSaved?: (p: Product) => void | Promise<void>;
}) {
  const editing = !!product;
  const [draft, setDraft] = useState<Draft>(() => ({
    name: product?.name ?? '',
    categoryId: product?.categoryId ?? null,
    unit: product?.unit ?? 'pc',
    price: product?.price ?? null,
    cost: product?.cost || null,
    stock: '',
    minStock: product ? formatQty(product.minStockMilli) : '',
    expiry: product?.expiry ?? '',
    quick: product?.quick ?? !initialBarcode,
    icon: product?.icon ?? null,
    color: product?.color ?? null,
    image: product?.image ?? null,
    active: product?.active ?? true,
  }));
  const [codes, setCodes] = useState<BarcodeInput[]>(() => (initialBarcode ? [{ code: initialBarcode, packSize: 1, packPrice: null }] : []));
  const [existing, setExisting] = useState<Barcode[]>(product ? barcodesOf(product.id) : []);
  // A new product gets a quick button when it has no real barcode (none, or
  // only an in-store one), unless the switch was set by hand.
  const [quickTouched, setQuickTouched] = useState(false);
  const autoQuick = [...existing, ...codes].every((c) => isInternalBarcode(c.code));
  const quick = product || quickTouched ? draft.quick : autoQuick;
  const [newCode, setNewCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [showLook, setShowLook] = useState(!initialBarcode && !editing);
  const canPrice = !editing || has('editProduct');
  const canCost = has('viewCost');
  // Setting the count of an existing product is a stock action.
  const canStock = !editing || has('receiveStock');
  const unitWord = draft.unit === 'kg' ? 'کیلۆ' : 'دانە';

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  async function addCode(raw: string, packSize = 1, packPrice: number | null = null) {
    const check = checkBarcode(raw);
    if (!check.ok) {
      sounds.error();
      toast(check.reason === 'checksum' ? 'بارکۆدەکە هەڵە خوێندرایەوە' : 'بارکۆد هەڵەیە', 'error');
      return;
    }
    const taken = lookupBarcode(check.code);
    if (taken && taken.product.id !== product?.id) {
      sounds.error();
      toast(`ئەم بارکۆدە هی «${taken.product.name}»ە`, 'error');
      return;
    }
    if (codes.some((c) => c.code === check.code) || existing.some((c) => c.code === check.code)) return;
    if (editing) {
      try {
        const row = await addBarcode(product!.id, { code: check.code, packSize, packPrice }, actor());
        setExisting((x) => [...x, row]);
        await refreshProducts([product!.id]);
      } catch (e) {
        toast(errorMessage(e), 'error');
        return;
      }
    } else {
      setCodes((x) => [...x, { code: check.code, packSize, packPrice }]);
    }
    sounds.beep();
  }

  // Scanning while the editor is open adds the barcode to this product.
  useEffect(() => scanner.push((code) => (void addCode(code), true)));

  async function genInternal() {
    const code = await nextInternalBarcode();
    await addCode(code);
  }

  async function dropExisting(b: Barcode) {
    if (!(await confirmAction('لابردنی بارکۆد', `بارکۆدی ${b.code} لەم کاڵایە لابدرێت؟`, { danger: true, confirmLabel: 'لابردن' }))) return;
    await removeBarcode(b.code, actor());
    setExisting((x) => x.filter((y) => y.code !== b.code));
    await refreshProducts([product!.id]);
  }

  async function save() {
    if (!draft.name.trim()) return toast('ناوی کاڵا بنووسە', 'error');
    if (draft.price === null) return toast('نرخی فرۆشتن بنووسە', 'error');
    const stockMilli = draft.stock.trim() ? parseQtyToMilli(draft.stock) : 0;
    const initialStock = draft.stock.trim() ? stockMilli : null;
    const minStockMilli = draft.minStock.trim() ? parseQtyToMilli(draft.minStock) : 0;
    if (stockMilli === null || minStockMilli === null) return toast('بڕی کۆگا هەڵەیە', 'error');
    if (draft.unit === 'pc' && (stockMilli % 1000 !== 0 || minStockMilli % 1000 !== 0)) return toast('ژمارەی دانە دەبێت ژمارەی تەواو بێت', 'error');
    const input = {
      name: draft.name,
      categoryId: draft.categoryId,
      price: draft.price,
      cost: draft.cost ?? 0,
      unit: draft.unit,
      minStockMilli,
      expiry: draft.expiry || null,
      quick,
      icon: draft.icon,
      color: draft.color,
      image: draft.image,
      active: draft.active,
    };
    setBusy(true);
    try {
      // Setting the count of an existing product works like a stock count:
      // someone other than the manager needs the manager's PIN, before anything is saved.
      if (editing && canStock && initialStock !== null && !isManager.value) await requestApproval('stock_set', `دانانی کۆگای «${product!.name}»`);
      let saved = editing ? await updateProduct(product!.id, { ...input, cost: canCost ? input.cost : product!.cost, price: canPrice ? input.price : product!.price }, actor()) : await createProduct(input, codes, initialStock, actor());
      // An existing product: the count typed in is what is on the shelf now.
      const counted = editing && canStock && initialStock !== null;
      if (counted) saved = await setStock(saved.id, initialStock, actor());
      await refreshProducts([saved.id]);
      toast(
        counted ? `پاشەکەوت کرا. کۆگای «${saved.name}»: ${formatQty(initialStock)} ${unitWord}` : editing ? 'گۆڕانکارییەکان پاشەکەوت کران' : `«${saved.name}» زیاد کرا`,
        'success',
      );
      await onSaved?.(saved);
      onClose();
    } catch (e) {
      if ((e as Error).message === 'cancelled') return;
      sounds.error();
      toast(errorMessage(e), 'error', 5000);
    } finally {
      setBusy(false);
    }
  }

  const allCodes: { code: string; packSize: number; packPrice: number | null; saved: boolean; internal?: boolean }[] = [
    ...existing.map((b) => ({ ...b, saved: true })),
    ...codes.map((c) => ({ ...c, saved: false })),
  ];

  return (
    <Dialog
      title={editing ? `دەستکاریکردنی «${product!.name}»` : 'کاڵای نوێ'}
      icon={<PackagePlus size={22} color="var(--orange)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          {editing && (
            <label class="row" style={{ gap: 8, fontWeight: 700 }}>
              <Switch on={draft.active} onChange={(v) => set('active', v)} /> چالاک
            </label>
          )}
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
          <button class="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? <Spinner /> : 'پاشەکەوت'} <span class="kbd">Enter</span>
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div class="grid-2" style={{ alignItems: 'start' }}>
          <div class="col" style={{ gap: 14 }}>
            <Field label="ناوی کاڵا">
              <input class="input" value={draft.name} onInput={(e) => set('name', (e.target as HTMLInputElement).value)} data-autofocus placeholder="بۆ نموونە: چیپسی لەیز 50 گرام" />
            </Field>
            <div class="grid-2">
              <Field label="پۆل">
                <select class="select" value={draft.categoryId ?? ''} onChange={(e) => set('categoryId', (e.target as HTMLSelectElement).value || null)}>
                  <option value="">—</option>
                  {categories.value.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="یەکە" hint={editing ? 'دوای فرۆشتن ناگۆڕدرێت' : undefined}>
                {editing ? (
                  <input class="input" disabled value={draft.unit === 'kg' ? 'کیلۆ' : 'دانە'} />
                ) : (
                  <Segmented value={draft.unit} onChange={(v) => set('unit', v)} options={[{ value: 'pc', label: 'دانە' }, { value: 'kg', label: 'کیلۆ' }]} />
                )}
              </Field>
            </div>
            <div class="grid-2">
              <Field label={draft.unit === 'kg' ? 'نرخی فرۆشتنی کیلۆیەک' : 'نرخی فرۆشتن'}>
                {canPrice ? <MoneyInput value={draft.price} onChange={(v) => set('price', v)} /> : <input class="input" disabled value={String(draft.price ?? '')} />}
              </Field>
              {canCost && (
                <Field label="نرخی کڕین" hint="ئارەزوومەندانە، بۆ حیسابی قازانج">
                  <MoneyInput value={draft.cost} onChange={(v) => set('cost', v)} />
                </Field>
              )}
            </div>
            <div class="grid-3">
              {!editing ? (
                <Field label={draft.unit === 'kg' ? 'کۆگا (کیلۆ)' : 'کۆگا (دانە)'} hint="ئارەزوومەندانە">
                  <input class="input num" dir="ltr" inputMode="decimal" value={draft.stock} onInput={(e) => set('stock', (e.target as HTMLInputElement).value)} />
                </Field>
              ) : (
                <Field
                  label={`${unitWord}ی ئێستا لە مارکێت`}
                  hint={
                    !canStock ? (
                      'تەنها بەڕێوەبەر یان کەسێک کە ڕێگەی ژماردنی کۆگای هەیە دەیگۆڕێت'
                    ) : product!.stockTracked ? (
                      <>
                        ئێستا <bdi class="num">{formatQty(product!.stockMilli)}</bdi> {unitWord}. بەتاڵ = نایگۆڕێت
                      </>
                    ) : (
                      <span class="warning-text">هێشتا نەژمێردراوە. ژمارەی ئێستای ڕەفەکە بنووسە</span>
                    )
                  }
                >
                  <input
                    class={`input num${canStock && !product!.stockTracked ? ' needs-count' : ''}`}
                    dir="ltr"
                    inputMode="decimal"
                    disabled={!canStock}
                    value={draft.stock}
                    placeholder={product!.stockTracked ? formatQty(product!.stockMilli) : 'نەژمێردراو'}
                    onInput={(e) => set('stock', (e.target as HTMLInputElement).value)}
                  />
                </Field>
              )}
              <Field label="کەمترین ئاست" hint="ئاگادارکردنەوە کە کەم بوو">
                <input class="input num" dir="ltr" inputMode="decimal" value={draft.minStock} onInput={(e) => set('minStock', (e.target as HTMLInputElement).value)} />
              </Field>
              <Field label="بەرواری بەسەرچوون" hint="ئارەزوومەندانە">
                <DateInput value={draft.expiry} allowClear placeholder="نییە" title="بەرواری بەسەرچوون" onChange={(v) => set('expiry', v)} />
              </Field>
            </div>
          </div>

          <div class="col" style={{ gap: 14 }}>
            <div class="field">
              <label>
                <BarcodeIcon size={16} /> بارکۆدەکان
              </label>
              <div class="card" style={{ background: 'var(--surface-2)' }}>
                {allCodes.length === 0 && (
                  <div class="empty" style={{ padding: 18 }}>
                    <ScanBarcode size={30} />
                    کاڵاکە سکان بکە بۆ زیادکردنی بارکۆدەکەی
                  </div>
                )}
                {allCodes.map((c) => (
                  <div key={c.code} class="list-item" style={{ padding: '8px 12px' }}>
                    <bdi class="num grow" style={{ fontWeight: 700 }}>
                      {c.code}
                    </bdi>
                    {c.packSize > 1 && <span class="badge blue">{c.packSize} دانە</span>}
                    {c.code.startsWith('20') && c.code.length === 13 && <span class="badge orange">ناوخۆیی</span>}
                    <button
                      type="button"
                      class="btn sm ghost icon"
                      aria-label="لابردن"
                      onClick={() => (c.saved ? void dropExisting(existing.find((x) => x.code === c.code)!) : setCodes((x) => x.filter((y) => y.code !== c.code)))}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
              <div class="row">
                <input class="input num grow" dir="ltr" placeholder="یان بە دەست بینووسە" value={newCode} onInput={(e) => setNewCode((e.target as HTMLInputElement).value)} onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    void addCode(newCode).then(() => setNewCode(''));
                  }
                }} />
                <button type="button" class="btn soft icon" onClick={() => void addCode(newCode).then(() => setNewCode(''))} aria-label="زیادکردن">
                  <Plus size={18} />
                </button>
              </div>
              <div class="row wrap">
                <button type="button" class="btn sm soft" onClick={() => void genInternal()}>
                  <Wand2 size={16} /> بارکۆدی ناوخۆیی
                </button>
                {draft.unit === 'pc' && <PackAdder onAdd={(code, size, price) => void addCode(code, size, price)} />}
              </div>
            </div>

            <div class="toggle-row" style={{ borderBottom: 0 }}>
              <div class="grow">
                <div>دوگمەی خێرا</div>
                <div class="hint">لە شاشەی فرۆشتن دوگمەیەکی بۆ دەبێت (بۆ کاڵای بێ بارکۆد)</div>
              </div>
              <Switch
                on={quick}
                onChange={(v) => {
                  setQuickTouched(true);
                  set('quick', v);
                }}
              />
            </div>

            <div class="row">
              <ProductBadge product={{ color: draft.color, categoryId: draft.categoryId, image: draft.image, icon: draft.icon }} size={52} />
              <button type="button" class="btn sm soft" onClick={() => setShowLook((v) => !v)}>
                ئایکۆن و ڕەنگ
              </button>
              <label class="btn sm soft" style={{ cursor: 'pointer' }}>
                <ImagePlus size={16} /> وێنە
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = (e.target as HTMLInputElement).files?.[0];
                    if (f) void resizeImage(f).then((url) => set('image', url)).catch(() => toast('وێنەکە نەخوێندرایەوە', 'error'));
                  }}
                />
              </label>
              {draft.image && (
                <button type="button" class="btn sm ghost" onClick={() => set('image', null)}>
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            {showLook && (
              <div class="col" style={{ gap: 10 }}>
                <div class="swatches">
                  <button type="button" style={{ background: 'var(--surface-3)' }} class={draft.color === null ? 'active' : ''} onClick={() => set('color', null)} title="ڕەنگی پۆل" />
                  {PALETTE.map((c) => (
                    <button type="button" key={c} style={{ background: c }} class={draft.color === c ? 'active' : ''} onClick={() => set('color', c)} />
                  ))}
                </div>
                <div class="icon-pick">
                  {Object.keys(PRODUCT_ICONS).map((name) => (
                    <button type="button" key={name} class={draft.icon === name ? 'active' : ''} onClick={() => set('icon', name)}>
                      <ProductIcon name={name} size={20} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </form>
    </Dialog>
  );
}

function PackAdder({ onAdd }: { onAdd: (code: string, size: number, price: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [size, setSize] = useState('12');
  const [price, setPrice] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    return scanner.push((c) => {
      setCode(c);
      sounds.beep();
      return true;
    });
  }, [open]);
  if (!open)
    return (
      <button type="button" class="btn sm soft" onClick={() => setOpen(true)}>
        <PackagePlus size={16} /> بارکۆدی کارتۆن/پاکەت
      </button>
    );
  return (
    <Dialog title="بارکۆدی کارتۆن یان پاکەت" size="narrow" onClose={() => setOpen(false)} footer={
      <button
        class="btn blue block"
        onClick={() => {
          const n = Number(size);
          if (!code || !Number.isInteger(n) || n < 2) return toast('بارکۆد و ژمارەی دانە بنووسە', 'error');
          onAdd(code, n, price);
          setOpen(false);
        }}
      >
        زیادکردن
      </button>
    }>
      <div class="col" style={{ gap: 12 }}>
        <p class="muted" style={{ margin: 0 }}>کارتۆنەکە سکان بکە. کە بفرۆشرێت، ژمارەی دانەکانی لە کۆگا کەم دەبێتەوە.</p>
        <Field label="بارکۆدی کارتۆن">
          <input class="input num" dir="ltr" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} placeholder="سکان بکە" />
        </Field>
        <div class="grid-2">
          <Field label="ژمارەی دانە">
            <input class="input num" dir="ltr" inputMode="numeric" value={size} onInput={(e) => setSize((e.target as HTMLInputElement).value)} />
          </Field>
          <Field label="نرخی کارتۆن" hint="بەتاڵ = دانە × نرخ">
            <MoneyInput value={price} onChange={setPrice} />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}
