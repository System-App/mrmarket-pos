import { useEffect, useState } from 'preact/hooks';
import { KeyRound, Lock } from 'lucide-preact';
import { formatDate, formatTime12, weekdayOf, WEEKDAY_NAMES, ymdOf } from '../../core/dates';
import { db } from '../../db/db';
import type { User } from '../../db/types';
import { lockRemainingMs, resetPinWithRecovery } from '../../db/users';
import { isValidPin, isWeakPin } from '../../core/crypto';
import { login } from '../session';
import { settings, toast, now } from '../state';
import { Avatar, Dialog, Field, PinEntry } from '../components/ui';
import { Wordmark } from '../components/Brand';
import { sounds } from '../../services/sound';

function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return 'بەیانیت باش';
  if (hour >= 12 && hour < 17) return 'ڕۆژت باش';
  if (hour >= 17 && hour < 22) return 'ئێوارەت باش';
  return 'شەوت باش';
}

export function LoginScreen() {
  const [users, setUsers] = useState<User[]>([]);
  const [selected, setSelected] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recover, setRecover] = useState(false);

  useEffect(() => {
    void db.users.toArray().then((all) => {
      const active = all.filter((u) => u.active).sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'manager' ? -1 : 1));
      setUsers(active);
      if (active.length === 1) setSelected(active[0]);
    });
  }, [recover]);

  async function submit(pin: string) {
    if (!selected) return;
    const wait = lockRemainingMs(selected.id);
    if (wait > 0) {
      setError(`زۆر جار هەڵە بوو. چاوەڕێ بکە ${Math.ceil(wait / 1000)} چرکە`);
      return;
    }
    setBusy(true);
    const ok = await login(selected, pin);
    setBusy(false);
    if (!ok) {
      sounds.error();
      const w = lockRemainingMs(selected.id);
      setError(w > 0 ? `زۆر جار هەڵە بوو. چاوەڕێ بکە ${Math.ceil(w / 1000)} چرکە` : 'PIN هەڵەیە');
    }
  }

  const t = now.value;
  return (
    <div class="login">
      <div class="login-hero">
        <img src="./icons/logo-900.webp" alt="MR Market" />
        <div class="greet">{greeting(new Date(t).getHours())}</div>
        <div class="clock figure">
          <bdi class="num">{formatTime12(t)}</bdi>
        </div>
        <div class="clock-date">
          {WEEKDAY_NAMES[weekdayOf(ymdOf(new Date(t)))]} <bdi class="num">{formatDate(ymdOf(new Date(t)))}</bdi>
        </div>
      </div>
      <div class="login-panel">
        <h1 class="login-title">{/^\s*mr\s*market\s*$/i.test(settings.value.market.name) ? <Wordmark /> : settings.value.market.name}</h1>
        <p class="login-sub">
          <Lock size={15} /> بۆ دەستپێکردن ناوی خۆت هەڵبژێرە
        </p>
        <div class="user-tiles">
          {users.map((u) => (
            <button
              key={u.id}
              class={`user-tile ${selected?.id === u.id ? 'active' : ''}`}
              onClick={() => {
                setSelected(u);
                setError(null);
              }}
            >
              <Avatar name={u.name} color={u.color} size={58} />
              <span>{u.name}</span>
              <small>{u.role === 'manager' ? 'بەڕێوەبەر' : 'کاشێر'}</small>
            </button>
          ))}
        </div>
        {selected && (
          <div style={{ marginTop: 22 }}>
            <PinEntry key={selected.id} onSubmit={(p) => void submit(p)} busy={busy} error={error} />
          </div>
        )}
        {selected?.role === 'manager' && (
          <button class="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setRecover(true)}>
            <KeyRound size={16} /> PINم لەبیر چووە
          </button>
        )}
      </div>
      {recover && selected && <RecoveryDialog manager={selected} onClose={() => setRecover(false)} />}
    </div>
  );
}

function RecoveryDialog({ manager, onClose }: { manager: User; onClose: () => void }) {
  const [key, setKey] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setErr(null);
    if (!isValidPin(pin) || isWeakPin(pin)) return setErr('PINی نوێ دەبێت 4 تا 6 ژمارە بێت و ئاسان نەبێت');
    if (pin !== pin2) return setErr('PINەکان وەک یەک نین');
    setBusy(true);
    const ok = await resetPinWithRecovery(key, manager.id, pin).catch(() => false);
    setBusy(false);
    if (!ok) return setErr('کلیلی گەڕاندنەوە هەڵەیە');
    toast('PINی نوێ دانرا', 'success');
    onClose();
  }

  return (
    <Dialog
      title={`PINی نوێ بۆ ${manager.name}`}
      onClose={onClose}
      footer={
        <>
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
          <button class="btn blue" disabled={busy} onClick={() => void submit()}>
            دانانی PINی نوێ
          </button>
        </>
      }
    >
      <div class="col" style={{ gap: 14 }}>
        <Field label="کلیلی گەڕاندنەوە" hint="ئەو کلیلەی لە کاتی دامەزراندندا نووسرایەوە">
          <input class="input num" dir="ltr" style={{ letterSpacing: '0.08em', textTransform: 'uppercase' }} value={key} onInput={(e) => setKey((e.target as HTMLInputElement).value)} placeholder="XXXX-XXXX-XXXX-XXXX" />
        </Field>
        <div class="grid-2">
          <Field label="PINی نوێ">
            <input class="input num" dir="ltr" type="password" inputMode="numeric" maxLength={6} value={pin} onInput={(e) => setPin((e.target as HTMLInputElement).value)} />
          </Field>
          <Field label="دووبارەی PIN">
            <input class="input num" dir="ltr" type="password" inputMode="numeric" maxLength={6} value={pin2} onInput={(e) => setPin2((e.target as HTMLInputElement).value)} />
          </Field>
        </div>
        {err && <div class="danger-text">{err}</div>}
      </div>
    </Dialog>
  );
}
