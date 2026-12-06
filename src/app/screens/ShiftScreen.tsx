import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { Banknote, Calculator, CircleAlert, CircleCheck, Clock, Eye, LockKeyhole, Printer, Scale, Wallet } from 'lucide-preact';
import { closingTimeOf } from '../../core/businessDay';
import { formatDate, formatDateTime, formatTime12 } from '../../core/dates';
import { formatNumber, IQD_DENOMINATIONS } from '../../core/money';
import { db } from '../../db/db';
import type { Shift, ShiftTotals } from '../../db/types';
import { closeShift, computeShiftTotals, expectedCashOf } from '../../db/shifts';
import { runBackup } from '../../services/backupService';
import { sounds } from '../../services/sound';
import { printHtml } from '../../services/print';
import { actor, refreshShift } from '../session';
import { errorMessage, isManager, now, openShift, settings, toast } from '../state';
import { navigate } from '../router';
import { useLive } from '../useLive';
import { Dialog, Empty, Field, Money, MoneyInput, Num, Segmented, Spinner } from '../components/ui';

type Tab = 'current' | 'history' | 'differences';

export function ShiftScreen() {
  const [tab, setTab] = useState<Tab>('current');
  const manager = isManager.value;
  return (
    <div class="page">
      <div class="page-head">
        <h1>شەفت</h1>
        <div class="grow" />
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'current', label: 'شەفتی ئێستا' },
            { value: 'history', label: 'شەفتە داخراوەکان' },
            ...(manager ? [{ value: 'differences' as Tab, label: 'جیاوازیی پارە' }] : []),
          ]}
        />
      </div>
      {tab === 'current' && <CurrentShift />}
      {tab === 'history' && <ShiftHistory />}
      {tab === 'differences' && manager && <Differences />}
    </div>
  );
}

function CurrentShift() {
  const shift = openShift.value;
  const totals = useLive(async () => (shift ? computeShiftTotals(shift.id) : null), [shift?.id]);
  const [closing, setClosing] = useState(false);
  const [closed, setClosed] = useState<Shift | null>(null);
  const lastClosed = useLive(() => db.shifts.where('status').equals('closed').reverse().sortBy('number').then((l) => l[0] ?? null), []);

  if (!shift) {
    return (
      <>
        <div class="card">
          <Empty icon={<Wallet size={48} />} title="هیچ شەفتێک کراوە نییە" text={lastClosed ? `دوایین شەفت (${lastClosed.number}) لە ${formatDateTime(lastClosed.closedAt!)} داخرا` : undefined}>
            <button class="btn primary lg" style={{ marginTop: 12 }} onClick={() => navigate('/sale')}>
              کردنەوەی شەفت
            </button>
          </Empty>
        </div>
        {closed && <ShiftReport shift={closed} onClose={() => setClosed(null)} />}
      </>
    );
  }

  const expected = totals ? expectedCashOf(shift.openingCash, totals) : null;
  const closeAt = closingTimeOf(shift.businessDate, settings.value.schedule);
  const minutesLeft = Math.round((closeAt - now.value) / 60_000);

  return (
    <>
      <div class="card shift-hero">
        <div class="stat-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)', width: 54, height: 54, borderRadius: 16 }}>
          <Clock size={28} />
        </div>
        <div class="grow">
          <div style={{ fontSize: 19, fontWeight: 800 }}>
            شەفتی <Num>{shift.number}</Num> کراوەیە
          </div>
          <div class="muted">
            {shift.openedByName} · <Num>{formatDateTime(shift.openedAt)}</Num> · ڕۆژی کار <Num>{formatDate(shift.businessDate)}</Num>
          </div>
          <div class={minutesLeft <= settings.value.reminders.closeMinutesBefore ? 'warning-text' : 'faint'} style={{ fontSize: 14, marginTop: 2 }}>
            کاتی داخستنی مارکێت: <Num>{formatTime12(closeAt)}</Num>
            {minutesLeft > 0 && minutesLeft <= 120 && <> (<Num>{formatNumber(minutesLeft)}</Num> خولەکی ماوە)</>}
            {minutesLeft <= 0 && ' (کاتی داخستن تێپەڕیوە)'}
          </div>
        </div>
        <button class="btn primary lg" onClick={() => setClosing(true)}>
          <LockKeyhole size={20} /> داخستنی شەفت
        </button>
      </div>

      {totals && (
        <>
          <div class="grid-4" style={{ margin: '14px 0' }}>
            <Stat label="فرۆشتن" value={<Money value={totals.salesTotal} />} hint={`${formatNumber(totals.salesCount)} وەسڵ`} />
            <Stat label="بە کاش" value={<Money value={totals.cashSales} />} />
            <Stat label="بە قەرز" value={<Money value={totals.creditSales} />} />
            <Stat label="پارەی قەرز وەرگیراو" value={<Money value={totals.debtPayments} />} />
          </div>
          <div class="grid-2">
            <div class="card">
              <div class="card-head">
                <Calculator size={18} /> <span class="grow">پارەی ناو چەکمەجە</span>
              </div>
              <div class="card-body col" style={{ gap: 8 }}>
                <Line label="پارەی سەرەتا" value={<Money value={shift.openingCash} />} />
                <Line label="+ فرۆشتنی کاش" value={<Money value={totals.cashSales} />} />
                <Line label="+ پارەی قەرز وەرگیراو" value={<Money value={totals.debtPayments} />} />
                <Line label="− پارەی گەڕاوە بۆ کڕیار" value={<Money value={totals.cashRefunds} />} />
                {isManager.value ? (
                  <Line label="دەبێت لە چەکمەجەدا بێت" value={<Money value={expected ?? 0} />} strong />
                ) : (
                  <div class="hint">بڕی پێویست لە کاتی داخستندا دوای ژماردن پیشان دەدرێت.</div>
                )}
              </div>
            </div>
            <div class="card">
              <div class="card-head">
                <Scale size={18} /> <span class="grow">وردەکاری</span>
              </div>
              <div class="card-body col" style={{ gap: 8 }}>
                <Line label="داشکاندن" value={<Money value={totals.discounts} />} />
                <Line label="گەڕاندنەوەی کاش" value={<Money value={totals.cashRefunds} />} />
                <Line label="گەڕاندنەوە لە قەرز" value={<Money value={totals.debtRefunds} />} />
                <Line label="کاڵای لابراو لە سەبەتە" value={<Num>{formatNumber(totals.removedLines)}</Num>} />
                {totals.byUser.length > 0 && <div class="label" style={{ marginTop: 6 }}>بەپێی کاشێر</div>}
                {totals.byUser.map((u) => (
                  <Line key={u.userId} label={`${u.userName} (${formatNumber(u.count)})`} value={<Money value={u.total} />} />
                ))}
              </div>
            </div>
          </div>
        </>
      )}
      {closing && totals && expected !== null && (
        <CloseShiftDialog
          shift={shift}
          expected={expected}
          onClose={() => setClosing(false)}
          onClosed={(s) => {
            setClosing(false);
            setClosed(s);
          }}
        />
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: ComponentChildren; hint?: string }) {
  return (
    <div class="card stat">
      <span class="label">{label}</span>
      <span class="value" style={{ fontSize: 22 }}>
        {value}
      </span>
      {hint && <span class="hint">{hint}</span>}
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: ComponentChildren; strong?: boolean }) {
  return (
    <div class={`totals-row ${strong ? 'strong' : ''}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function CloseShiftDialog({ shift, expected, onClose, onClosed }: { shift: Shift; expected: number; onClose: () => void; onClosed: (s: Shift) => void }) {
  const [mode, setMode] = useState<'notes' | 'total'>('notes');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [direct, setDirect] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(isManager.value);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const fromNotes = IQD_DENOMINATIONS.reduce((s, d) => s + d * (counts[d] ?? 0), 0);
  const counted = mode === 'notes' ? fromNotes : direct ?? 0;
  const difference = counted - expected;
  const entered = mode === 'notes' ? Object.values(counts).some((n) => n > 0) : direct !== null;

  function setCount(d: number, n: number) {
    setCounts((c) => ({ ...c, [d]: Math.max(0, Math.min(99999, Math.round(n) || 0)) }));
    if (!isManager.value) setRevealed(false);
  }

  async function submit() {
    if (!revealed) {
      setRevealed(true);
      return;
    }
    if (difference !== 0 && !note.trim()) {
      toast('جیاوازیی پارە هەیە، هۆکارەکەی بنووسە', 'error');
      return;
    }
    setBusy(true);
    try {
      const denominations = mode === 'notes' ? Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0)) : null;
      const closed = await closeShift(shift.id, counted, denominations, note, actor());
      await refreshShift();
      sounds.success();
      toast(`شەفتی ${closed.number} داخرا`, 'success');
      void runBackup('shift');
      if (settings.value.printing.enabled) void printShiftReport(closed).catch((e) => toast(errorMessage(e), 'error'));
      onClosed(closed);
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
          داخستنی شەفتی <Num>{shift.number}</Num>
        </span>
      }
      icon={<LockKeyhole size={22} color="var(--orange)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button class="btn primary lg" disabled={busy || !entered} onClick={() => void submit()}>
            {busy ? <Spinner /> : revealed ? 'داخستنی شەفت' : 'بینینی ئەنجام'}
          </button>
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
        </>
      }
    >
      <div class="row" style={{ marginBottom: 12 }}>
        <span class="muted grow">پارەی ناو چەکمەجە بژمێرە.</span>
        <Segmented
          value={mode}
          onChange={(m) => {
            setMode(m);
            if (!isManager.value) setRevealed(false);
          }}
          options={[
            { value: 'notes', label: 'بەپێی پارە' },
            { value: 'total', label: 'کۆی گشتی' },
          ]}
        />
      </div>
      {mode === 'notes' ? (
        <div class="denoms">
          {IQD_DENOMINATIONS.map((d) => {
            const n = counts[d] ?? 0;
            return (
              <div key={d} class="denom">
                <div class="denom-note">
                  <Banknote size={18} />
                  <Num>{formatNumber(d)}</Num>
                </div>
                <div class="qty-stepper">
                  <button onClick={() => setCount(d, n - 1)} disabled={n <= 0} aria-label="کەمکردنەوە">
                    −
                  </button>
                  <input
                    class="denom-input num"
                    inputMode="numeric"
                    value={n || ''}
                    placeholder="0"
                    onFocus={(e) => (e.target as HTMLInputElement).select()}
                    onInput={(e) => setCount(d, Number((e.target as HTMLInputElement).value.replace(/\D/g, '')))}
                  />
                  <button onClick={() => setCount(d, n + 1)} aria-label="زیادکردن">
                    +
                  </button>
                </div>
                <div class="denom-sum">
                  <Money value={d * n} currency={false} />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Field label="کۆی پارەی ژمێردراو">
          <MoneyInput
            value={direct}
            onChange={(v) => {
              setDirect(v);
              if (!isManager.value) setRevealed(false);
            }}
            large
            autoFocus
          />
        </Field>
      )}
      <div class="close-summary">
        <div>
          <span class="muted">ژمێردراو</span>
          <b style={{ fontSize: 24 }}>
            <Money value={counted} />
          </b>
        </div>
        {revealed ? (
          <>
            <div>
              <span class="muted">دەبێت هەبێت</span>
              <b style={{ fontSize: 20 }}>
                <Money value={expected} />
              </b>
            </div>
            <div>
              <span class="muted">جیاوازی</span>
              <b style={{ fontSize: 24 }} class={difference === 0 ? 'success-text' : difference < 0 ? 'danger-text' : 'warning-text'}>
                {difference === 0 ? (
                  <>
                    <CircleCheck size={20} /> ڕێکە
                  </>
                ) : (
                  <>
                    {difference < 0 ? 'کەمە' : 'زیادە'} <Money value={Math.abs(difference)} />
                  </>
                )}
              </b>
            </div>
          </>
        ) : (
          <div class="hint" style={{ alignSelf: 'center' }}>
            <Eye size={14} /> دوای ژماردن «بینینی ئەنجام» دابگرە.
          </div>
        )}
      </div>
      {revealed && difference !== 0 && (
        <Field label="هۆکاری جیاوازی (پێویستە)">
          <input class="input" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="بۆ نموونە: باقی هەڵە درا" />
        </Field>
      )}
    </Dialog>
  );
}

function ShiftHistory() {
  const [limit, setLimit] = useState(30);
  const shifts = useLive(() => db.shifts.where('status').equals('closed').reverse().sortBy('number'), []);
  const [open, setOpen] = useState<Shift | null>(null);
  if (shifts === undefined) return null;
  return (
    <div class="card" style={{ overflow: 'hidden' }}>
      {shifts.length === 0 ? (
        <Empty icon={<Clock size={48} />} title="هێشتا هیچ شەفتێک دانەخراوە" />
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
            {shifts.slice(0, limit).map((s) => (
              <tr key={s.id} class="clickable" onClick={() => setOpen(s)}>
                <td>
                  <b>
                    <Num>#{s.number}</Num>
                  </b>
                </td>
                <td>
                  <Num>{formatDate(s.businessDate)}</Num>
                </td>
                <td>
                  {s.openedByName}
                  <div class="hint num">{formatTime12(s.openedAt)}</div>
                </td>
                <td>
                  {s.closedByName}
                  <div class="hint num">{s.closedAt ? formatTime12(s.closedAt) : ''}</div>
                </td>
                <td class="end">
                  <Money value={s.totals?.salesTotal ?? 0} />
                </td>
                <td class="end">
                  <Money value={s.countedCash ?? 0} />
                </td>
                <td class="end">
                  <DiffBadge value={s.difference ?? 0} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shifts.length > limit && (
        <div style={{ padding: 12, textAlign: 'center' }}>
          <button class="btn soft" onClick={() => setLimit((l) => l + 60)}>
            پیشاندانی زیاتر
          </button>
        </div>
      )}
      {open && <ShiftReport shift={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function DiffBadge({ value }: { value: number }) {
  if (value === 0)
    return (
      <span class="badge green">
        <CircleCheck size={14} /> ڕێک
      </span>
    );
  return (
    <span class={`badge ${value < 0 ? 'red' : 'yellow'}`}>
      {value < 0 ? 'کەم' : 'زیاد'} <Money value={Math.abs(value)} />
    </span>
  );
}

function ShiftReport({ shift: s, onClose }: { shift: Shift; onClose: () => void }) {
  const t = s.totals;
  return (
    <Dialog
      title={
        <span>
          ڕاپۆرتی شەفتی <Num>{s.number}</Num>
        </span>
      }
      icon={<Clock size={22} color="var(--blue)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button class="btn soft" onClick={() => void printShiftReport(s).catch((e) => toast(errorMessage(e), 'error'))}>
            <Printer size={18} /> چاپ
          </button>
          <div class="grow" />
          <button class="btn primary" onClick={onClose}>
            باشە
          </button>
        </>
      }
    >
      <div class="grid-2">
        <div class="col" style={{ gap: 8 }}>
          <Line label="ڕۆژی کار" value={<Num>{formatDate(s.businessDate)}</Num>} />
          <Line label="کرایەوە" value={<span>{s.openedByName} · <Num>{formatDateTime(s.openedAt)}</Num></span>} />
          <Line label="داخرا" value={<span>{s.closedByName} · <Num>{s.closedAt ? formatDateTime(s.closedAt) : ''}</Num></span>} />
          <Line label="پارەی سەرەتا" value={<Money value={s.openingCash} />} />
          {t && (
            <>
              <Line label="فرۆشتن" value={<span><Money value={t.salesTotal} /> (<Num>{formatNumber(t.salesCount)}</Num>)</span>} />
              <Line label="بە کاش" value={<Money value={t.cashSales} />} />
              <Line label="بە قەرز" value={<Money value={t.creditSales} />} />
              <Line label="پارەی قەرز وەرگیراو" value={<Money value={t.debtPayments} />} />
              <Line label="گەڕاندنەوەی کاش" value={<Money value={t.cashRefunds} />} />
              <Line label="داشکاندن" value={<Money value={t.discounts} />} />
              <Line label="کاڵای لابراو لە سەبەتە" value={<Num>{formatNumber(t.removedLines)}</Num>} />
            </>
          )}
        </div>
        <div class="col" style={{ gap: 8 }}>
          <Line label="دەبێت هەبێت" value={<Money value={s.expectedCash ?? 0} />} />
          <Line label="ژمێردراو" value={<Money value={s.countedCash ?? 0} />} strong />
          <div class="totals-row">
            <span>جیاوازی</span>
            <DiffBadge value={s.difference ?? 0} />
          </div>
          {s.note && <div class="hint">تێبینی: {s.note}</div>}
          {s.denominations && (
            <div class="card" style={{ padding: 10, marginTop: 6 }}>
              {Object.entries(s.denominations)
                .sort((a, b) => Number(b[0]) - Number(a[0]))
                .map(([d, n]) => (
                  <div key={d} class="totals-row">
                    <span>
                      <Num>{formatNumber(Number(d))}</Num> × <Num>{formatNumber(n)}</Num>
                    </span>
                    <Money value={Number(d) * n} />
                  </div>
                ))}
            </div>
          )}
          {t && t.byUser.length > 0 && (
            <>
              <div class="label" style={{ marginTop: 6 }}>
                بەپێی کاشێر
              </div>
              {t.byUser.map((u) => (
                <Line key={u.userId} label={`${u.userName} (${formatNumber(u.count)})`} value={<Money value={u.total} />} />
              ))}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Differences() {
  const shifts = useLive(() => db.shifts.where('status').equals('closed').toArray(), []);
  const rows = useMemo(() => {
    const by = new Map<string, { name: string; count: number; short: number; over: number; shortCount: number }>();
    for (const s of shifts ?? []) {
      const key = s.closedBy ?? '';
      const r = by.get(key) ?? { name: s.closedByName ?? '—', count: 0, short: 0, over: 0, shortCount: 0 };
      r.count += 1;
      const d = s.difference ?? 0;
      if (d < 0) (r.short += -d), (r.shortCount += 1);
      if (d > 0) r.over += d;
      by.set(key, r);
    }
    return [...by.values()].sort((a, b) => b.short - a.short);
  }, [shifts]);
  const withDiff = (shifts ?? []).filter((s) => (s.difference ?? 0) !== 0).sort((a, b) => b.number - a.number);
  if (shifts === undefined) return null;
  return (
    <div class="col" style={{ gap: 14 }}>
      <div class="card" style={{ overflow: 'hidden' }}>
        <div class="card-head">
          <span class="grow">بەپێی کەسی داخەر</span>
        </div>
        {rows.length === 0 ? (
          <Empty title="هێشتا هیچ شەفتێک دانەخراوە" />
        ) : (
          <table class="table">
            <thead>
              <tr>
                <th>ناو</th>
                <th class="end">شەفت</th>
                <th class="end">جاری کەمی</th>
                <th class="end">کۆی کەمی</th>
                <th class="end">کۆی زیادە</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td>
                    <b>{r.name}</b>
                  </td>
                  <td class="end">
                    <Num>{formatNumber(r.count)}</Num>
                  </td>
                  <td class="end">
                    <Num>{formatNumber(r.shortCount)}</Num>
                  </td>
                  <td class="end danger-text">
                    <Money value={r.short} />
                  </td>
                  <td class="end">
                    <Money value={r.over} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div class="card" style={{ overflow: 'hidden' }}>
        <div class="card-head">
          <CircleAlert size={18} /> <span class="grow">شەفتەکانی جیاوازییان هەبووە</span>
        </div>
        {withDiff.length === 0 ? (
          <Empty icon={<CircleCheck size={40} />} title="هەموو شەفتەکان ڕێک بوون" />
        ) : (
          <table class="table">
            <tbody>
              {withDiff.slice(0, 100).map((s) => (
                <tr key={s.id}>
                  <td>
                    <Num>#{s.number}</Num>
                  </td>
                  <td>
                    <Num>{formatDate(s.businessDate)}</Num>
                  </td>
                  <td>{s.closedByName}</td>
                  <td class="muted">{s.note}</td>
                  <td class="end">
                    <DiffBadge value={s.difference ?? 0} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/** Shift summary on the receipt printer (or A4 when no receipt printer is set). */
export async function printShiftReport(s: Shift): Promise<void> {
  const st = settings.value;
  const t: ShiftTotals | null = s.totals;
  const width = st.printing.paperWidth;
  const row = (a: string, b: string, strong = false) => `<div class="row${strong ? ' b' : ''}"><span>${a}</span><span class="num">${b}</span></div>`;
  const money = (n: number) => `${formatNumber(n)} د.ع`;
  const esc = (x: string) => x.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
  const body = `<div class="r">
    <div class="h">${esc(st.market.name)}</div>
    <div class="c">ڕاپۆرتی شەفتی ${s.number}</div>
    <div class="sep"></div>
    ${row('ڕۆژی کار', formatDate(s.businessDate))}
    ${row('کرایەوە', `${esc(s.openedByName)} ${formatTime12(s.openedAt)}`)}
    ${row('داخرا', `${esc(s.closedByName ?? '')} ${s.closedAt ? formatTime12(s.closedAt) : ''}`)}
    <div class="sep"></div>
    ${t ? row('فرۆشتن', `${money(t.salesTotal)} (${t.salesCount})`) + row('کاش', money(t.cashSales)) + row('قەرز', money(t.creditSales)) + row('پارەی قەرز', money(t.debtPayments)) + row('گەڕاندنەوە', money(t.cashRefunds)) + row('داشکاندن', money(t.discounts)) : ''}
    <div class="sep"></div>
    ${row('پارەی سەرەتا', money(s.openingCash))}
    ${row('دەبێت هەبێت', money(s.expectedCash ?? 0))}
    ${row('ژمێردراو', money(s.countedCash ?? 0), true)}
    ${row('جیاوازی', (s.difference ?? 0) === 0 ? 'ڕێک' : money(s.difference ?? 0), true)}
    ${s.note ? `<div>${esc(s.note)}</div>` : ''}
  </div>`;
  const css = `.r{width:${width - 6}mm;font-size:${width === 58 ? 10.5 : 12}pt}.h{text-align:center;font-weight:800;font-size:1.3em}.c{text-align:center}
    .sep{border-top:1px dashed #000;margin:2mm 0}.row{display:flex;justify-content:space-between;gap:2mm}.b{font-weight:800}`;
  await printHtml(body, css, `size: ${width}mm auto; margin: 0`);
}
