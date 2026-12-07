import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  BellRing,
  CircleCheck,
  FileDown,
  HandCoins,
  History,
  IdCard,
  ImageDown,
  Lock,
  LockOpen,
  Pencil,
  Phone,
  Search,
  ShieldCheck,
  UserMinus,
  UserPlus,
  UserRound,
  Users,
  WalletMinimal,
} from 'lucide-preact';
import { customerCardPayload, parseCustomerCard } from '../../core/barcode';
import { formatDate, formatDateTime } from '../../core/dates';
import { formatNumber } from '../../core/money';
import { matchesQuery, normalizeForSearch, toLatinDigits } from '../../core/text';
import { db } from '../../db/db';
import type { Customer, DebtTx } from '../../db/types';
import {
  addOpeningDebt,
  agingOf,
  createCustomer,
  recordPayment,
  setCustomerActive,
  setCustomerFrozen,
  updateCustomer,
  writeOffDebt,
  type DebtAging,
} from '../../db/customers';
import { scanner } from '../../services/scanner';
import { sounds } from '../../services/sound';
import { printHtml, qrSvg } from '../../services/print';
import { actor, requestApproval, requirePermission } from '../session';
import { businessDate, confirmAction, errorMessage, isManager, openShift, settings, toast } from '../state';
import { useLive } from '../useLive';
import { elementToPdf, elementToPng } from '../download';
import { Dialog, Empty, Field, initialOf, Money, MoneyInput, Num, NumPad, Spinner, applyPadKey } from '../components/ui';

type Filter = 'debt' | 'all' | 'old' | 'frozen' | 'inactive';

export const AGE_LABEL: Record<DebtAging['bucket'], string> = {
  none: '',
  fresh: 'کەمتر لە 30 ڕۆژ',
  warning: '30 تا 60 ڕۆژ',
  old: 'زیاتر لە 60 ڕۆژ',
};
export const AGE_CLASS: Record<DebtAging['bucket'], string> = { none: '', fresh: 'green', warning: 'yellow', old: 'red' };

const TX_LABEL: Record<DebtTx['type'], string> = {
  sale: 'کڕین بە قەرز',
  payment: 'پارەدانەوە',
  return: 'گەڕاندنەوەی کاڵا',
  writeoff: 'بەخشین',
  opening: 'قەرزی پێشوو',
};

/** Aging of every customer, from the whole debt ledger. */
function useAging(txs: DebtTx[] | undefined, today: string): Map<string, DebtAging> {
  return useMemo(() => {
    const byCustomer = new Map<string, DebtTx[]>();
    for (const t of txs ?? []) {
      const list = byCustomer.get(t.customerId);
      if (list) list.push(t);
      else byCustomer.set(t.customerId, [t]);
    }
    const out = new Map<string, DebtAging>();
    for (const [id, list] of byCustomer) out.set(id, agingOf(list, today));
    return out;
  }, [txs, today]);
}

function usageOf(c: Customer): number {
  return c.limit > 0 ? c.balance / c.limit : c.balance > 0 ? 1 : 0;
}

export function UsageBar({ customer }: { customer: Customer }) {
  const u = usageOf(customer);
  const warn = settings.value.debt.warnPercent / 100;
  const color = u >= 1 ? 'var(--danger)' : u >= warn ? 'var(--warning)' : 'var(--success)';
  return (
    <div class="usage-bar" title={`${Math.round(u * 100)}%`}>
      <div style={{ width: `${Math.min(100, Math.round(u * 100))}%`, background: color }} />
    </div>
  );
}

export function CustomersScreen() {
  const today = businessDate.value;
  const customers = useLive(() => db.customers.toArray(), []);
  const txs = useLive(() => db.debtTx.toArray(), []);
  const aging = useAging(txs, today);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('debt');
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [reminder, setReminder] = useState(false);

  useEffect(
    () =>
      scanner.push((code) => {
        const card = parseCustomerCard(code);
        if (!card) return false;
        void db.customers
          .where('cardCode')
          .equals(card)
          .first()
          .then((c) => {
            if (!c) {
              sounds.error();
              toast('ئەم کارتە ناناسرێت', 'error');
              return;
            }
            sounds.beep();
            setSelected(c.id);
            setFilter(c.active ? 'all' : 'inactive');
          });
        return true;
      }),
    [],
  );

  const list = useMemo(() => {
    const nq = normalizeForSearch(q);
    const digits = toLatinDigits(q).replace(/\D/g, '');
    return (customers ?? [])
      .filter((c) => {
        if (filter === 'inactive' ? c.active : !c.active) return false;
        if (filter === 'debt' && c.balance <= 0) return false;
        if (filter === 'frozen' && !c.frozen) return false;
        if (filter === 'old' && aging.get(c.id)?.bucket !== 'old') return false;
        if (!nq) return true;
        return matchesQuery(c.nameNorm, nq) || (digits.length >= 3 && c.phone.includes(digits));
      })
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  }, [customers, q, filter, aging]);

  const active = (customers ?? []).filter((c) => c.active);
  const totalDebt = active.reduce((s, c) => s + Math.max(0, c.balance), 0);
  const debtors = active.filter((c) => c.balance > 0).length;
  const oldDebt = active.reduce((s, c) => s + (aging.get(c.id)?.bucket === 'old' ? c.balance : 0), 0);
  const current = (customers ?? []).find((c) => c.id === selected) ?? null;
  const dayOfMonth = Number(today.slice(8));

  async function startNew() {
    if (!isManager.value) {
      try {
        await requestApproval('customer_create', 'زیادکردنی کڕیاری قەرز');
      } catch {
        return;
      }
    }
    setEditing('new');
  }

  return (
    <div class="page fill">
      {dayOfMonth <= 3 && debtors > 0 && (
        <div class="banner info" style={{ borderRadius: 14, marginBottom: 14 }}>
          <BellRing size={20} />
          <span class="grow">سەرەتای مانگە: کاتی بیرخستنەوەی قەرزدارەکانە ({formatNumber(debtors)} کەس).</span>
          <button class="btn sm blue" onClick={() => setReminder(true)}>
            لیستی بیرخستنەوە
          </button>
        </div>
      )}
      <div class="grid-3" style={{ marginBottom: 14 }}>
        <div class="card stat">
          <span class="label">کۆی قەرزی کڕیاران</span>
          <span class="value" style={{ fontSize: 24 }}>
            <Money value={totalDebt} />
          </span>
        </div>
        <div class="card stat">
          <span class="label">قەرزدار</span>
          <span class="value" style={{ fontSize: 24 }}>
            <Num>{formatNumber(debtors)}</Num> <small class="muted" style={{ fontSize: 15 }}>کەس</small>
          </span>
        </div>
        <div class="card stat">
          <span class="label">قەرزی کۆن (زیاتر لە 60 ڕۆژ)</span>
          <span class={`value ${oldDebt > 0 ? 'danger-text' : ''}`} style={{ fontSize: 24 }}>
            <Money value={oldDebt} />
          </span>
        </div>
      </div>

      <div class="customers fill-grow">
        <div class="card customers-list">
          <div style={{ padding: 12, borderBottom: '1px solid var(--border)' }} class="col">
            <div class="row">
              <div class="input-wrap grow">
                <Search size={18} />
                <input class="input" placeholder="ناو، مۆبایل، یان کارت سکان بکە" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
              </div>
              <button class="btn primary icon" title="کڕیاری نوێ" aria-label="کڕیاری نوێ" onClick={() => void startNew()}>
                <UserPlus size={20} />
              </button>
            </div>
            <div class="row wrap" style={{ gap: 6 }}>
              {(
                [
                  ['debt', 'قەرزدار'],
                  ['all', 'هەموو'],
                  ['old', 'قەرزی کۆن'],
                  ['frozen', 'ڕاگیراو'],
                  ['inactive', 'لابراو'],
                ] as [Filter, string][]
              ).map(([id, label]) => (
                <button key={id} class={`btn sm ${filter === id ? 'blue' : 'soft'}`} onClick={() => setFilter(id)}>
                  {label}
                </button>
              ))}
              <button class="btn sm ghost" style={{ marginInlineStart: 'auto' }} onClick={() => setReminder(true)} title="لیستی بیرخستنەوە">
                <BellRing size={16} />
              </button>
            </div>
          </div>
          <div class="customers-scroll">
            {customers === undefined ? null : list.length === 0 ? (
              <Empty icon={<Users size={44} />} title={customers.length ? 'هیچ کڕیارێک نییە' : 'هێشتا کڕیار زیاد نەکراوە'} text={customers.length ? undefined : 'بۆ فرۆشتن بە قەرز، سەرەتا کڕیار زیاد بکە'} />
            ) : (
              list.map((c) => {
                const ag = aging.get(c.id);
                return (
                  <button key={c.id} class={`list-item customer-item ${selected === c.id ? 'sel' : ''}`} onClick={() => setSelected(c.id)}>
                    <span class="avatar" style={{ background: c.frozen ? 'var(--text-3)' : 'var(--blue)' }}>
                      {initialOf(c.name)}
                    </span>
                    <div class="grow" style={{ minWidth: 0 }}>
                      <div class="row" style={{ gap: 6 }}>
                        <b class="ellipsis">{c.name}</b>
                        {c.frozen && <Lock size={14} color="var(--danger)" />}
                      </div>
                      {c.balance > 0 && <UsageBar customer={c} />}
                    </div>
                    <div style={{ textAlign: 'end' }}>
                      <b class={c.balance > 0 ? '' : 'faint'}>
                        <Money value={c.balance} />
                      </b>
                      {ag && ag.bucket !== 'none' && (
                        <div>
                          <span class={`badge ${AGE_CLASS[ag.bucket]}`}>
                            <Num>{formatNumber(ag.ageDays)}</Num> ڕۆژ
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
        <div class="customers-detail">
          {current ? (
            <CustomerDetail key={current.id} customer={current} aging={aging.get(current.id) ?? null} onEdit={() => setEditing(current)} />
          ) : (
            <div class="card" style={{ height: '100%' }}>
              <Empty icon={<UserRound size={48} />} title="کڕیارێک هەڵبژێرە" text="یان کارتی کڕیار سکان بکە" />
            </div>
          )}
        </div>
      </div>

      {editing && (
        <CustomerEditor
          customer={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(c) => {
            setEditing(null);
            setSelected(c.id);
            if (filter === 'debt' && c.balance <= 0) setFilter('all');
          }}
        />
      )}
      {reminder && <ReminderDialog customers={active.filter((c) => c.balance > 0)} aging={aging} onClose={() => setReminder(false)} />}
    </div>
  );
}

function CustomerDetail({ customer: c, aging, onEdit }: { customer: Customer; aging: DebtAging | null; onEdit: () => void }) {
  const [dialog, setDialog] = useState<'pay' | 'writeoff' | 'opening' | 'statement' | null>(null);
  const txs = useLive(() => db.debtTx.where('customerId').equals(c.id).toArray(), [c.id]);
  const recent = useMemo(() => [...(txs ?? [])].sort((a, b) => b.at - a.at).slice(0, 40), [txs]);
  const manager = isManager.value;
  const remaining = Math.max(0, c.limit - c.balance);
  const shift = openShift.value;

  async function payAll() {
    if (!shift) return toast('بۆ وەرگرتنی پارە سەرەتا شەفت بکەرەوە', 'error');
    let approval;
    try {
      approval = await requirePermission('debtPayment', 'وەرگرتنی پارەی قەرز');
    } catch {
      return;
    }
    const ok = await confirmAction('هەمووی دایەوە', `${c.name} هەموو قەرزەکەی (${formatNumber(c.balance)} د.ع) دایەوە؟ ئەم پارەیە دەچێتە ناو شەفتەکەوە.`, { confirmLabel: 'بەڵێ، وەرمگرت' });
    if (!ok) return;
    try {
      await recordPayment(c.id, c.balance, actor(), shift.id, approval ? `ڕەزامەندی ${approval.byName}` : '', settings.value.schedule);
      sounds.success();
      toast(`${c.name} قەرزەکەی تەواو دایەوە`, 'success');
    } catch (e) {
      sounds.error();
      toast(errorMessage(e), 'error');
    }
  }

  async function toggleFrozen() {
    try {
      await setCustomerFrozen(c.id, !c.frozen, actor());
      toast(c.frozen ? 'هەژمارەکە کرایەوە' : 'هەژمارەکە ڕاگیرا', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  async function toggleActive() {
    if (c.active) {
      const ok = await confirmAction('لابردنی کڕیار', `«${c.name}» لە لیستی کڕیاران لادەبرێت (مێژووەکەی دەمێنێت).`, { danger: true, confirmLabel: 'لابردن' });
      if (!ok) return;
    }
    try {
      await setCustomerActive(c.id, !c.active, actor());
      toast(c.active ? 'کڕیارەکە لابرا' : 'کڕیارەکە گەڕایەوە', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  return (
    <div class="card customer-detail">
      <div class="customer-head">
        <span class="avatar lg" style={{ background: c.frozen ? 'var(--text-3)' : 'var(--blue)' }}>
          {initialOf(c.name)}
        </span>
        <div class="grow">
          <h2 style={{ margin: 0, fontSize: 21 }}>{c.name}</h2>
          <div class="row wrap muted" style={{ gap: 14, fontSize: 14 }}>
            {c.phone && (
              <span class="row" style={{ gap: 4 }}>
                <Phone size={14} /> <Num>{c.phone}</Num>
              </span>
            )}
            {c.note && <span>{c.note}</span>}
            {c.frozen && <span class="badge red">ڕاگیراوە</span>}
            {!c.active && <span class="badge">لابراوە</span>}
          </div>
        </div>
        {manager && (
          <button class="btn soft sm" onClick={onEdit}>
            <Pencil size={16} /> دەستکاری
          </button>
        )}
      </div>

      <div class="grid-3" style={{ padding: '0 18px' }}>
        <div class="mini-stat">
          <span>قەرزی ئێستا</span>
          <b class={c.balance > 0 ? 'danger-text' : 'success-text'} style={{ fontSize: 24 }}>
            <Money value={c.balance} />
          </b>
        </div>
        <div class="mini-stat">
          <span>سنووری قەرز</span>
          <b>{c.limit > 0 ? <Money value={c.limit} /> : <span class="faint">دیاری نەکراوە</span>}</b>
          {c.limit > 0 && (
            <span class="hint">
              ماوە: <Money value={remaining} />
            </span>
          )}
        </div>
        <div class="mini-stat">
          <span>تەمەنی قەرز</span>
          {aging && aging.bucket !== 'none' ? (
            <>
              <b>
                <span class={`badge ${AGE_CLASS[aging.bucket]}`} style={{ fontSize: 14, height: 28 }}>
                  <Num>{formatNumber(aging.ageDays)}</Num> ڕۆژ
                </span>
              </b>
              <span class="hint">
                کۆنترین قەرزی نەدراو: <Num>{formatDate(aging.oldestUnpaidDate!)}</Num>
              </span>
            </>
          ) : (
            <b class="faint">—</b>
          )}
        </div>
      </div>
      {c.balance > 0 && c.limit > 0 && (
        <div style={{ padding: '10px 18px 0' }}>
          <UsageBar customer={c} />
        </div>
      )}

      <div class="row wrap" style={{ padding: 18, gap: 8 }}>
        <button class="btn primary" disabled={c.balance <= 0} onClick={() => setDialog('pay')}>
          <HandCoins size={18} /> وەرگرتنی پارە
        </button>
        <button class="btn success" disabled={c.balance <= 0} onClick={() => void payAll()}>
          <CircleCheck size={18} /> هەمووی دایەوە
        </button>
        <button class="btn soft" onClick={() => setDialog('statement')}>
          <History size={18} /> کەشف حساب
        </button>
        <button class="btn soft" onClick={() => void printCard(c)}>
          <IdCard size={18} /> کارتی QR
        </button>
        {manager && (
          <>
            <button class="btn soft" onClick={() => setDialog('opening')}>
              <WalletMinimal size={18} /> قەرزی پێشوو
            </button>
            <button class="btn soft" disabled={c.balance <= 0} onClick={() => setDialog('writeoff')}>
              <ShieldCheck size={18} /> بەخشین
            </button>
            <button class="btn soft" onClick={() => void toggleFrozen()}>
              {c.frozen ? <LockOpen size={18} /> : <Lock size={18} />} {c.frozen ? 'کردنەوەی هەژمار' : 'ڕاگرتنی هەژمار'}
            </button>
            {(c.balance === 0 || !c.active) && (
              <button class="btn ghost" onClick={() => void toggleActive()}>
                <UserMinus size={18} /> {c.active ? 'لابردن' : 'گەڕاندنەوە'}
              </button>
            )}
          </>
        )}
      </div>

      <div class="card-head" style={{ borderTop: '1px solid var(--border)' }}>
        <span class="grow">دوایین جووڵەکان</span>
      </div>
      <div class="customer-tx">
        {recent.length === 0 ? (
          <div class="empty" style={{ padding: 24 }}>
            هیچ جووڵەیەک نییە
          </div>
        ) : (
          <table class="table">
            <tbody>
              {recent.map((t) => (
                <tr key={t.id}>
                  <td style={{ width: 170, whiteSpace: 'nowrap' }}>
                    <Num>{formatDateTime(t.at)}</Num>
                  </td>
                  <td>
                    <b>{TX_LABEL[t.type]}</b>
                    <div class="hint">
                      {t.userName}
                      {t.note ? `، ${t.note}` : ''}
                    </div>
                  </td>
                  <td class="end">
                    <b class={t.amount > 0 ? 'danger-text' : 'success-text'}>
                      <Money value={t.amount} sign />
                    </b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {dialog === 'pay' && <AmountDialog kind="pay" customer={c} onClose={() => setDialog(null)} />}
      {dialog === 'writeoff' && <AmountDialog kind="writeoff" customer={c} onClose={() => setDialog(null)} />}
      {dialog === 'opening' && <AmountDialog kind="opening" customer={c} onClose={() => setDialog(null)} />}
      {dialog === 'statement' && <StatementDialog customer={c} onClose={() => setDialog(null)} />}
    </div>
  );
}

function AmountDialog({ kind, customer: c, onClose }: { kind: 'pay' | 'writeoff' | 'opening'; customer: Customer; onClose: () => void }) {
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const shift = openShift.value;
  const titles = { pay: 'وەرگرتنی پارەی قەرز', writeoff: 'بەخشینی قەرز', opening: 'تۆمارکردنی قەرزی پێشوو' };
  const max = kind === 'opening' ? Infinity : c.balance;
  const value = amount ?? 0;
  const valid = value > 0 && value <= max && (kind !== 'writeoff' || note.trim().length > 0) && (kind !== 'pay' || !!shift);

  async function submit() {
    if (!valid || busy) return;
    let approval = null;
    if (kind === 'pay') {
      try {
        approval = await requirePermission('debtPayment', 'وەرگرتنی پارەی قەرز');
      } catch {
        return;
      }
    }
    setBusy(true);
    try {
      const s = settings.value.schedule;
      if (kind === 'pay') await recordPayment(c.id, value, actor(), shift!.id, [note.trim(), approval ? `ڕەزامەندی ${approval.byName}` : ''].filter(Boolean).join('، '), s);
      else if (kind === 'writeoff') await writeOffDebt(c.id, value, note, actor(), s);
      else await addOpeningDebt(c.id, value, note, actor(), s);
      sounds.success();
      toast(kind === 'pay' ? `${formatNumber(value)} د.ع وەرگیرا. قەرزی ماوە: ${formatNumber(c.balance - value)} د.ع` : 'تۆمار کرا', 'success', 4500);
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
      title={titles[kind]}
      icon={<HandCoins size={22} color="var(--orange)" />}
      size="narrow"
      onClose={onClose}
      footer={
        <>
          <button class={`btn ${kind === 'writeoff' ? 'danger' : 'primary'} lg grow`} disabled={!valid || busy} onClick={() => void submit()}>
            {busy ? <Spinner /> : 'تۆمارکردن'}
          </button>
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
        </>
      }
    >
      <div class="row" style={{ marginBottom: 10 }}>
        <span class="grow">
          <b>{c.name}</b>
          <div class="hint">
            قەرزی ئێستا: <Money value={c.balance} />
          </div>
        </span>
        {kind !== 'opening' && (
          <button class="btn soft sm" onClick={() => setAmount(c.balance)}>
            هەمووی
          </button>
        )}
      </div>
      {kind === 'pay' && !shift && <div class="banner warn" style={{ borderRadius: 10, marginBottom: 10 }}>بۆ وەرگرتنی پارە سەرەتا شەفت بکەرەوە.</div>}
      <MoneyInput value={amount} onChange={setAmount} large autoFocus onEnter={() => void submit()} />
      {value > max && <div class="hint danger-text">بڕەکە لە قەرزەکە زیاترە</div>}
      <div style={{ margin: '10px 0' }}>
        <NumPad onKey={(k) => setAmount((a) => {
          const next = applyPadKey(a === null ? '' : String(a), k, 10);
          return next === '' ? null : Number(next);
        })} />
      </div>
      <Field label={kind === 'writeoff' ? 'هۆکاری بەخشین (پێویستە)' : 'تێبینی'}>
        <input class="input" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder={kind === 'opening' ? 'بۆ نموونە: قەرزی دەفتەری کۆن' : ''} />
      </Field>
      {kind === 'pay' && value > 0 && value <= max && (
        <div class="hint" style={{ marginTop: 8 }}>
          دوای ئەمە قەرزی ماوە: <b><Money value={c.balance - value} /></b>
        </div>
      )}
    </Dialog>
  );
}

export function CustomerEditor({ customer, onClose, onSaved }: { customer: Customer | null; onClose: () => void; onSaved: (c: Customer) => void }) {
  const [name, setName] = useState(customer?.name ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [note, setNote] = useState(customer?.note ?? '');
  const [limit, setLimit] = useState<number | null>(customer ? customer.limit : null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim()) return toast('ناوی کڕیار بنووسە', 'error');
    setBusy(true);
    try {
      const input = { name, phone, note, limit: limit ?? 0 };
      const saved = customer ? await updateCustomer(customer.id, input, actor()) : await createCustomer(input, actor());
      sounds.success();
      toast(customer ? 'زانیاری کڕیار نوێ کرایەوە' : `«${saved.name}» زیاد کرا`, 'success');
      onSaved(saved);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={customer ? 'دەستکاری کڕیار' : 'کڕیاری نوێ'}
      icon={<UserPlus size={22} color="var(--orange)" />}
      onClose={onClose}
      footer={
        <>
          <button class="btn primary lg" disabled={busy} onClick={() => void save()}>
            {busy ? <Spinner /> : 'پاشەکەوت'}
          </button>
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
        </>
      }
    >
      <div class="col" style={{ gap: 14 }}>
        <Field label="ناوی کڕیار">
          <input class="input" data-autofocus value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </Field>
        <div class="grid-2">
          <Field label="ژمارەی مۆبایل">
            <input class="input num" dir="ltr" inputMode="tel" value={phone} placeholder="0750 000 0000" onInput={(e) => setPhone((e.target as HTMLInputElement).value)} />
          </Field>
          <Field label="سنووری قەرز" hint={`کە گەیشتە ${settings.value.debt.warnPercent}% ئاگادار دەکرێتەوە، لە سنوورەکەدا قفڵ دەبێت`}>
            <MoneyInput value={limit} onChange={setLimit} placeholder="0" />
          </Field>
        </div>
        <Field label="تێبینی">
          <input class="input" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="بۆ نموونە: ناونیشان یان ناسینەوە" />
        </Field>
      </div>
    </Dialog>
  );
}

function StatementDialog({ customer: c, onClose }: { customer: Customer; onClose: () => void }) {
  const txs = useLive(() => db.debtTx.where('customerId').equals(c.id).toArray(), [c.id]);
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'png' | 'pdf' | null>(null);
  const rows = useMemo(() => {
    const sorted = [...(txs ?? [])].sort((a, b) => a.at - b.at);
    let running = 0;
    return sorted.map((t) => ({ ...t, running: (running += t.amount) }));
  }, [txs]);
  const m = settings.value.market;
  const fileBase = `MRMarket-${c.name.replace(/[\\/:*?"<>|#&']/g, '').trim() || 'customer'}-${businessDate.value}`;

  async function exportAs(kind: 'png' | 'pdf') {
    if (!ref.current) return;
    setBusy(kind);
    try {
      if (kind === 'png') await elementToPng(ref.current, `${fileBase}.png`);
      else await elementToPdf(ref.current, `${fileBase}.pdf`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      title="کەشف حساب"
      icon={<History size={22} color="var(--blue)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button class="btn primary" disabled={!!busy} onClick={() => void exportAs('png')}>
            {busy === 'png' ? <Spinner /> : <ImageDown size={18} />} وێنە (بۆ واتسئاپ)
          </button>
          <button class="btn soft" disabled={!!busy} onClick={() => void exportAs('pdf')}>
            {busy === 'pdf' ? <Spinner /> : <FileDown size={18} />} PDF
          </button>
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            داخستن
          </button>
        </>
      }
    >
      <div class="statement" ref={ref}>
        <div class="statement-head">
          <img src="./icons/logo-360.webp" alt="" width={84} />
          <div class="grow">
            <div style={{ fontSize: 20, fontWeight: 800 }}>{m.name}</div>
            {m.phone && <div class="num">{m.phone}</div>}
            {m.address && <div>{m.address}</div>}
          </div>
          <div style={{ textAlign: 'end' }}>
            <div style={{ fontSize: 18, fontWeight: 800 }}>کەشف حساب</div>
            <div>
              بەروار: <Num>{formatDate(businessDate.value)}</Num>
            </div>
          </div>
        </div>
        <div class="statement-customer">
          <div>
            <span class="muted">کڕیار: </span>
            <b>{c.name}</b> {c.phone && <Num>{c.phone}</Num>}
          </div>
          <div>
            <span class="muted">قەرزی ماوە: </span>
            <b style={{ fontSize: 20 }}>
              <Money value={c.balance} />
            </b>
          </div>
        </div>
        <table class="table statement-table">
          <thead>
            <tr>
              <th>بەروار</th>
              <th>جۆر</th>
              <th class="end">قەرز</th>
              <th class="end">پارەدان</th>
              <th class="end">ماوە</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>
                  <Num>{formatDateTime(t.at)}</Num>
                </td>
                <td>
                  {TX_LABEL[t.type]}
                  {t.note && t.type !== 'payment' ? <div class="hint">{t.note}</div> : null}
                </td>
                <td class="end">{t.amount > 0 ? <Money value={t.amount} currency={false} /> : ''}</td>
                <td class="end">{t.amount < 0 ? <Money value={-t.amount} currency={false} /> : ''}</td>
                <td class="end">
                  <b>
                    <Money value={t.running} currency={false} />
                  </b>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: 24 }} class="muted">
                  هیچ جووڵەیەک نییە
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div class="statement-foot">{m.footer}</div>
      </div>
    </Dialog>
  );
}

function ReminderDialog({ customers, aging, onClose }: { customers: Customer[]; aging: Map<string, DebtAging>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const sorted = [...customers].sort((a, b) => (aging.get(b.id)?.ageDays ?? 0) - (aging.get(a.id)?.ageDays ?? 0) || b.balance - a.balance);
  const total = sorted.reduce((s, c) => s + c.balance, 0);

  return (
    <Dialog
      title="لیستی بیرخستنەوەی قەرز"
      icon={<BellRing size={22} color="var(--orange)" />}
      size="wide"
      onClose={onClose}
      footer={
        <>
          <button
            class="btn primary"
            disabled={busy || sorted.length === 0}
            onClick={async () => {
              if (!ref.current) return;
              setBusy(true);
              try {
                await elementToPng(ref.current, `MRMarket-debts-${businessDate.value}.png`);
              } catch (e) {
                toast(errorMessage(e), 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            <ImageDown size={18} /> وێنە
          </button>
          <div class="grow" />
          <button class="btn soft" onClick={onClose}>
            داخستن
          </button>
        </>
      }
    >
      <div ref={ref} class="statement">
        <div class="row" style={{ marginBottom: 10 }}>
          <b class="grow" style={{ fontSize: 17 }}>
            قەرزدارەکان، <Num>{formatDate(businessDate.value)}</Num>
          </b>
          <span>
            کۆ: <b><Money value={total} /></b>
          </span>
        </div>
        <table class="table">
          <thead>
            <tr>
              <th>کڕیار</th>
              <th>مۆبایل</th>
              <th>کۆنترین قەرز</th>
              <th class="end">قەرز</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((c) => {
              const ag = aging.get(c.id);
              return (
                <tr key={c.id}>
                  <td>
                    <b>{c.name}</b>
                  </td>
                  <td>
                    <Num>{c.phone || '—'}</Num>
                  </td>
                  <td>
                    {ag && ag.bucket !== 'none' ? (
                      <span class={`badge ${AGE_CLASS[ag.bucket]}`}>
                        <Num>{formatDate(ag.oldestUnpaidDate!)}</Num> (<Num>{formatNumber(ag.ageDays)}</Num> ڕۆژ)
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td class="end">
                    <b>
                      <Money value={c.balance} />
                    </b>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

/** Prints a credit-card sized customer card with a QR code (scanned at the till). */
export async function printCard(c: Customer): Promise<void> {
  const m = settings.value.market;
  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
  const logo = new URL('./icons/logo-360.webp', document.baseURI).href;
  const body = `
    <div class="card">
      <div class="top"><img src="${logo}" alt=""><div><div class="m">${esc(m.name)}</div><div class="s">کارتی کڕیار</div></div></div>
      <div class="mid"><div class="qr">${qrSvg(customerCardPayload(c.cardCode), 3)}</div>
        <div class="info"><div class="n">${esc(c.name)}</div>${c.phone ? `<div class="num p">${esc(c.phone)}</div>` : ''}<div class="num code">${esc(c.cardCode)}</div></div>
      </div>
    </div>`;
  const css = `
    .card{width:85.6mm;height:54mm;border-radius:3.5mm;overflow:hidden;background:linear-gradient(135deg,#00246C,#0033A6);color:#fff;padding:4mm;display:flex;flex-direction:column;gap:2.5mm}
    .top{display:flex;align-items:center;gap:3mm}.top img{width:15mm;height:auto}.m{font-weight:900;font-size:13pt}.s{font-size:8pt;color:#FD7E03;font-weight:700}
    .mid{display:flex;align-items:center;gap:4mm;flex:1}.qr{background:#fff;padding:1.6mm;border-radius:2mm;width:27mm;height:27mm}.qr svg{width:100%;height:100%}
    .n{font-weight:800;font-size:12pt}.p{font-size:9pt;opacity:.9}.code{font-size:8pt;letter-spacing:.12em;opacity:.75;margin-top:1mm}`;
  try {
    await printHtml(body, css, 'size: 85.6mm 54mm; margin: 0');
  } catch (e) {
    toast(errorMessage(e), 'error');
  }
}
