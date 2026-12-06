import { Moon, Printer, Receipt, ShoppingCart, Store, Volume2 } from 'lucide-preact';
import type { Sale } from '../../../db/types';
import { printReceipt } from '../../../services/print';
import { sounds } from '../../../services/sound';
import { errorMessage, settings, toast } from '../../state';
import { Field, Segmented, Switch } from '../../components/ui';
import { Section, SaveBar, SetRow, useSettingsDraft } from './common';

export function MarketSettings() {
  const { draft, setDraft, dirty, busy, save, reset } = useSettingsDraft(
    (s) => s.market,
    (s, market) => ({ ...s, market }),
    'زانیاریی مارکێت',
  );
  const set = (k: keyof typeof draft, v: string) => setDraft({ ...draft, [k]: v });
  return (
    <>
      <Section title="زانیاریی مارکێت" hint="لەسەر وەسڵ و کەشف حساب و ڕاپۆرتەکان دەردەکەوێت" icon={<Store size={22} color="var(--orange)" />}>
        <div class="grid-2">
          <Field label="ناوی مارکێت">
            <input class="input" value={draft.name} onInput={(e) => set('name', (e.target as HTMLInputElement).value)} />
          </Field>
          <Field label="ژمارەی تەلەفۆن">
            <input class="input num" dir="ltr" value={draft.phone} onInput={(e) => set('phone', (e.target as HTMLInputElement).value)} />
          </Field>
        </div>
        <Field label="ناونیشان">
          <input class="input" value={draft.address} onInput={(e) => set('address', (e.target as HTMLInputElement).value)} />
        </Field>
        <Field label="نووسینی خوارەوەی وەسڵ">
          <input class="input" value={draft.footer} onInput={(e) => set('footer', (e.target as HTMLInputElement).value)} />
        </Field>
      </Section>
      <SaveBar dirty={dirty} busy={busy} onReset={reset} onSave={() => void save((d) => (d.name.trim() ? null : 'ناوی مارکێت پێویستە'))} />
    </>
  );
}

const NUM = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)));

export function SaleSettings() {
  const { draft, setDraft, dirty, busy, save, reset } = useSettingsDraft(
    (s) => ({ sale: s.sale, stock: s.stock, debt: s.debt, security: s.security, sound: s.sound, theme: s.theme, reminders: s.reminders }),
    (s, p) => ({ ...s, ...p }),
    'فرۆشتن و کۆگا',
  );
  const d = draft;
  return (
    <>
      <Section title="فرۆشتن" icon={<ShoppingCart size={22} color="var(--orange)" />}>
        <SetRow label="فرۆشتن کاتێک کۆگا لە سیستەمدا نەماوە" hint="کاڵاکان لە کاتی فرۆشتندا فێر دەبن، بۆیە باشترە ڕێگە بدرێت؛ تەنها ئاگادار دەکرێتەوە.">
          <Switch on={d.sale.allowNegativeStock} onChange={(v) => setDraft({ ...d, sale: { ...d.sale, allowNegativeStock: v } })} label="فرۆشتن بە کۆگای سفر" />
        </SetRow>
        <SetRow label="خڕکردنەوەی نرخی کاڵای کیلۆیی" hint="بۆ نموونە 1,130 دەبێت بە 1,250">
          <Segmented
            value={d.sale.kgRoundStep}
            onChange={(v) => setDraft({ ...d, sale: { ...d.sale, kgRoundStep: v } })}
            options={[
              { value: 0 as const, label: 'نەخێر' },
              { value: 250 as const, label: '250 د.ع' },
            ]}
          />
        </SetRow>
        <SetRow label="ماوەی پیشاندانی «باقی بۆ کڕیار»" hint="دوای تەواوبوونی فرۆشتن (چرکە)">
          <input class="input num" style={{ width: 90 }} type="number" min={1} max={30} value={d.sale.summarySeconds} onInput={(e) => setDraft({ ...d, sale: { ...d.sale, summarySeconds: NUM((e.target as HTMLInputElement).value, 1, 30) } })} />
        </SetRow>
        <SetRow label="ئاگادارکردنەوەی سنووری قەرز" hint="کاتێک قەرزی کڕیار گەیشتە ئەم ڕێژەیەی سنوورەکەی">
          <input class="input num" style={{ width: 90 }} type="number" min={50} max={100} value={d.debt.warnPercent} onInput={(e) => setDraft({ ...d, debt: { warnPercent: NUM((e.target as HTMLInputElement).value, 50, 100) } })} />
          <span class="muted">%</span>
        </SetRow>
        <SetRow label="بیرخستنەوەی داخستنی شەفت" hint="چەند خولەک پێش کاتی داخستنی مارکێت (0 = هیچ)">
          <input class="input num" style={{ width: 90 }} type="number" min={0} max={180} value={d.reminders.closeMinutesBefore} onInput={(e) => setDraft({ ...d, reminders: { closeMinutesBefore: NUM((e.target as HTMLInputElement).value, 0, 180) } })} />
          <span class="muted">خولەک</span>
        </SetRow>
      </Section>
      <Section title="کۆگا" icon={<Receipt size={22} color="var(--blue)" />}>
        <SetRow label="ئاگادارکردنەوەی بەسەرچوون" hint="چەند ڕۆژ پێش بەسەرچوون">
          <input class="input num" style={{ width: 90 }} type="number" min={1} max={90} value={d.stock.expiryWarnDays} onInput={(e) => setDraft({ ...d, stock: { ...d.stock, expiryWarnDays: NUM((e.target as HTMLInputElement).value, 1, 90) } })} />
          <span class="muted">ڕۆژ</span>
        </SetRow>
        <SetRow label="کاڵای نەفرۆشراو" hint="کاڵایەک کە لەم ماوەیەدا نەفرۆشرابێت">
          <input class="input num" style={{ width: 90 }} type="number" min={7} max={365} value={d.stock.deadDays} onInput={(e) => setDraft({ ...d, stock: { ...d.stock, deadDays: NUM((e.target as HTMLInputElement).value, 7, 365) } })} />
          <span class="muted">ڕۆژ</span>
        </SetRow>
        <SetRow label="لیستی کڕین" hint="تێکڕای فرۆشتنی ئەم چەند ڕۆژە × هەمان ژمارە − کۆگا">
          <input class="input num" style={{ width: 90 }} type="number" min={3} max={60} value={d.stock.shoppingDays} onInput={(e) => setDraft({ ...d, stock: { ...d.stock, shoppingDays: NUM((e.target as HTMLInputElement).value, 3, 60) } })} />
          <span class="muted">ڕۆژ</span>
        </SetRow>
      </Section>
      <Section title="ئاسایش و ڕووکار" icon={<Moon size={22} color="var(--blue)" />}>
        <SetRow label="قفڵبوونی خۆکار" hint="ئەگەر کەس دەستی بە سیستەمەکە نەدا (0 = هیچ)">
          <input class="input num" style={{ width: 90 }} type="number" min={0} max={120} value={d.security.autoLockMinutes} onInput={(e) => setDraft({ ...d, security: { autoLockMinutes: NUM((e.target as HTMLInputElement).value, 0, 120) } })} />
          <span class="muted">خولەک</span>
        </SetRow>
        <SetRow label="ڕووکار">
          <Segmented
            value={d.theme}
            onChange={(v) => setDraft({ ...d, theme: v })}
            options={[
              { value: 'light' as const, label: 'ڕووناک' },
              { value: 'dark' as const, label: 'تاریک' },
              { value: 'auto' as const, label: 'وەک ویندۆز' },
            ]}
          />
        </SetRow>
        <SetRow label="دەنگ" hint="دەنگی سکان، هەڵە و تەواوبوون">
          <Switch on={d.sound.enabled} onChange={(v) => setDraft({ ...d, sound: { ...d.sound, enabled: v } })} label="دەنگ" />
        </SetRow>
        {d.sound.enabled && (
          <SetRow label="بەرزی دەنگ">
            <input type="range" min={0.1} max={1} step={0.1} value={d.sound.volume} onInput={(e) => setDraft({ ...d, sound: { ...d.sound, volume: Number((e.target as HTMLInputElement).value) } })} />
            <button class="btn soft icon sm" title="تاقیکردنەوە" onClick={() => sounds.beep()}>
              <Volume2 size={18} />
            </button>
          </SetRow>
        )}
      </Section>
      <SaveBar dirty={dirty} busy={busy} onReset={reset} onSave={() => void save()} />
    </>
  );
}

export function PrintingSettings() {
  const { draft, setDraft, dirty, busy, save, reset } = useSettingsDraft(
    (s) => s.printing,
    (s, printing) => ({ ...s, printing }),
    'چاپکردن',
  );
  async function testPrint() {
    const st = settings.value;
    const sample: Sale = {
      id: 'test',
      number: 0,
      createdAt: Date.now(),
      businessDate: '',
      userId: '',
      userName: 'تاقیکردنەوە',
      shiftId: '',
      lines: [
        { key: '1', productId: null, name: 'کاڵای تاقیکردنەوە', barcode: null, unit: 'pc', packSize: 1, qtyMilli: 2000, unitPrice: 1500, total: 3000, unitCost: 0, originalPrice: null, returnedMilli: 0, note: null },
        { key: '2', productId: null, name: 'Pepsi 330ml', barcode: null, unit: 'pc', packSize: 1, qtyMilli: 1000, unitPrice: 750, total: 750, unitCost: 0, originalPrice: null, returnedMilli: 0, note: null },
      ],
      subtotal: 3750,
      discount: 0,
      total: 3750,
      cashPart: 3750,
      cashReceived: 5000,
      change: 1250,
      creditPart: 0,
      customerId: null,
      customerName: null,
      approvals: [],
      returnedTotal: 0,
      status: 'done',
    };
    const prev = st.printing;
    // Print with the draft settings even before saving them.
    settings.value = { ...st, printing: draft };
    try {
      await printReceipt(sample);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      settings.value = { ...settings.value, printing: prev };
    }
  }
  return (
    <>
      <Section title="چاپکردنی وەسڵ" hint="ئەگەر پرینتەری وەسڵت هەیە چالاکی بکە. ئەگەر پرینتەر نییە، کوژاوە بێت." icon={<Printer size={22} color="var(--orange)" />}>
        <SetRow label="چاپکردن چالاکە">
          <Switch on={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} label="چاپکردن" />
        </SetRow>
        {draft.enabled && (
          <>
            <SetRow label="پانی کاغەز">
              <Segmented
                value={draft.paperWidth}
                onChange={(v) => setDraft({ ...draft, paperWidth: v })}
                options={[
                  { value: 80 as const, label: '80 ملم' },
                  { value: 58 as const, label: '58 ملم' },
                ]}
              />
            </SetRow>
            <SetRow label="چاپکردن بە شێوەی بنەڕەت" hint="کاشێر دەتوانێت لە کاتی پارەداندا بیگۆڕێت">
              <Switch on={draft.printByDefault} onChange={(v) => setDraft({ ...draft, printByDefault: v })} label="چاپی بنەڕەت" />
            </SetRow>
            <SetRow label="لۆگۆ لەسەر وەسڵ">
              <Switch on={draft.showLogo} onChange={(v) => setDraft({ ...draft, showLogo: v })} label="لۆگۆ" />
            </SetRow>
            <SetRow label="تاقیکردنەوە" hint="پرینتەری وەسڵ دەبێت لە ویندۆزدا وەک «Default printer» دابنرێت. ئایکۆنی سەر دێسکتۆپ بە بێ پرسیار چاپ دەکات.">
              <button class="btn soft" onClick={() => void testPrint()}>
                <Printer size={18} /> چاپی تاقیکردنەوە
              </button>
            </SetRow>
          </>
        )}
      </Section>
      <SaveBar dirty={dirty} busy={busy} onReset={reset} onSave={() => void save()} />
    </>
  );
}
