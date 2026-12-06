import { useState } from 'preact/hooks';
import { KeyRound, Pencil, ShieldCheck, UserCheck, UserPlus, UserX, Users as UsersIcon } from 'lucide-preact';
import { isValidPin, isWeakPin } from '../../../core/crypto';
import { PERMISSIONS, PRESETS, type Permission, type PermissionSet } from '../../../core/permissions';
import { toLatinDigits } from '../../../core/text';
import { db } from '../../../db/db';
import type { User } from '../../../db/types';
import { changePin, createUser, regenerateRecoveryKey, setUserActive, updateUser, USER_COLORS } from '../../../db/users';
import { actor, reloadCurrentUser } from '../../session';
import { confirmAction, currentUser, errorMessage, toast } from '../../state';
import { useLive } from '../../useLive';
import { Avatar, Dialog, Field, Segmented, Spinner } from '../../components/ui';
import { Section } from './common';

export function UsersSettings() {
  const users = useLive(() => db.users.toArray(), []);
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [pinFor, setPinFor] = useState<User | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const me = currentUser.value!;
  const list = [...(users ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'manager' ? -1 : 1));

  async function toggle(u: User) {
    if (u.active) {
      const ok = await confirmAction('ڕاگرتنی بەکارهێنەر', `«${u.name}» ناتوانێت بچێتە ژوورەوە. مێژووەکەی دەمێنێت.`, { danger: true, confirmLabel: 'ڕاگرتن' });
      if (!ok) return;
    }
    try {
      await setUserActive(u.id, !u.active, actor());
      toast(u.active ? 'ڕاگیرا' : 'چالاک کرایەوە', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  async function newRecovery() {
    const ok = await confirmAction('کلیلی گەڕاندنەوەی نوێ', 'کلیلی کۆن کار ناکات. کلیلە نوێیەکە بنووسەوە و لە شوێنێکی پارێزراو دایبنێ.', { confirmLabel: 'دروستکردن' });
    if (!ok) return;
    try {
      setRecovery(await regenerateRecoveryKey(actor()));
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  return (
    <>
      <Section title="بەکارهێنەران" hint="هەر کاشێرێک ناو و PINی خۆی هەیە. بەڕێوەبەر دیاری دەکات چی بکات؛ ئەوەی ڕێگەی پێ نەدراوە بە PINی بەڕێوەبەر دەکرێت." icon={<UsersIcon size={22} color="var(--orange)" />}>
        <div class="col" style={{ gap: 8 }}>
          {list.map((u) => {
            const count = PERMISSIONS.filter((p) => u.permissions[p.key]).length;
            return (
              <div key={u.id} class="list-item card" style={{ opacity: u.active ? 1 : 0.6 }}>
                <Avatar name={u.name} color={u.color} size={42} />
                <div class="grow">
                  <div class="row" style={{ gap: 8 }}>
                    <b>{u.name}</b>
                    {u.id === me.id && <span class="badge">تۆ</span>}
                    <span class={`badge ${u.role === 'manager' ? 'orange' : 'blue'}`}>{u.role === 'manager' ? 'بەڕێوەبەر' : 'کاشێر'}</span>
                    {!u.active && <span class="badge red">ڕاگیراو</span>}
                  </div>
                  <div class="hint">
                    {u.role === 'manager' ? 'هەموو دەسەڵاتەکان' : `${count} دەسەڵات${u.permissions.discount ? ` · داشکاندن تا ${u.maxDiscountPercent}%` : ''}`}
                  </div>
                </div>
                <button class="btn soft sm" onClick={() => setEditing(u)}>
                  <Pencil size={16} /> دەستکاری
                </button>
                <button class="btn soft sm" onClick={() => setPinFor(u)}>
                  <KeyRound size={16} /> PIN
                </button>
                {u.id !== me.id && (
                  <button class="btn ghost sm" onClick={() => void toggle(u)} title={u.active ? 'ڕاگرتن' : 'چالاککردنەوە'}>
                    {u.active ? <UserX size={16} /> : <UserCheck size={16} />}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div>
          <button class="btn primary" onClick={() => setEditing('new')}>
            <UserPlus size={18} /> بەکارهێنەری نوێ
          </button>
        </div>
      </Section>

      <Section title="کلیلی گەڕاندنەوە" hint="ئەگەر بەڕێوەبەر PINەکەی لەبیر چوو، بەم کلیلە PINی نوێ دادەنرێت. ئەگەر کلیلەکەت ون کردووە، یەکێکی نوێ دروست بکە." icon={<ShieldCheck size={22} color="var(--blue)" />}>
        {recovery ? (
          <>
            <div class="recovery-key">{recovery}</div>
            <div class="hint">ئەم کلیلە تەنها ئێستا پیشان دەدرێت. بینووسەوە.</div>
            <div>
              <button class="btn soft" onClick={() => setRecovery(null)}>
                نووسیمەوە
              </button>
            </div>
          </>
        ) : (
          <div>
            <button class="btn soft" onClick={() => void newRecovery()}>
              <KeyRound size={18} /> دروستکردنی کلیلی نوێ
            </button>
          </div>
        )}
      </Section>

      {editing && <UserEditor user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {pinFor && <PinDialog user={pinFor} onClose={() => setPinFor(null)} />}
    </>
  );
}

function PinFields({ pin, setPin, pin2, setPin2 }: { pin: string; setPin: (v: string) => void; pin2: string; setPin2: (v: string) => void }) {
  const clean = (v: string) => toLatinDigits(v).replace(/\D/g, '').slice(0, 6);
  const weak = pin.length >= 4 && isWeakPin(pin);
  return (
    <div class="grid-2">
      <Field label="PIN (4 تا 6 ژمارە)" error={weak ? 'ئەم PINە زۆر ئاسانە' : null}>
        <input class="input num" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onInput={(e) => setPin(clean((e.target as HTMLInputElement).value))} />
      </Field>
      <Field label="دووبارە PIN" error={pin2.length >= pin.length && pin2 && pin2 !== pin ? 'وەک یەک نین' : null}>
        <input class="input num" type="password" inputMode="numeric" autoComplete="new-password" value={pin2} onInput={(e) => setPin2(clean((e.target as HTMLInputElement).value))} />
      </Field>
    </div>
  );
}

function pinProblem(pin: string, pin2: string): string | null {
  if (!isValidPin(pin)) return 'PIN دەبێت 4 تا 6 ژمارە بێت';
  if (isWeakPin(pin)) return 'ئەم PINە زۆر ئاسانە، ژمارەیەکی تر هەڵبژێرە';
  if (pin !== pin2) return 'دووبارەی PIN وەک یەک نییە';
  return null;
}

function UserEditor({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [name, setName] = useState(user?.name ?? '');
  const [role, setRole] = useState<User['role']>(user?.role ?? 'cashier');
  const [color, setColor] = useState(user?.color ?? USER_COLORS[1]);
  const [perms, setPerms] = useState<PermissionSet>(user?.permissions ?? { ...PRESETS[0].perms });
  const [maxDiscount, setMaxDiscount] = useState(user?.maxDiscountPercent ?? 0);
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);

  function toggle(k: Permission) {
    setPerms((p) => ({ ...p, [k]: !p[k] }));
  }

  async function save() {
    if (!name.trim()) return toast('ناو پێویستە', 'error');
    if (!user) {
      const problem = pinProblem(pin, pin2);
      if (problem) return toast(problem, 'error');
    }
    setBusy(true);
    try {
      const input = { name, role, permissions: perms, maxDiscountPercent: perms.discount ? maxDiscount : 0, color };
      if (user) await updateUser(user.id, input, actor());
      else await createUser(input, pin, actor());
      await reloadCurrentUser();
      toast(user ? 'پاشەکەوت کرا' : `«${name.trim()}» زیاد کرا`, 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={user ? `دەستکاری «${user.name}»` : 'بەکارهێنەری نوێ'}
      icon={<UserPlus size={22} color="var(--orange)" />}
      size="wide"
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
        <div class="grid-2">
          <Field label="ناو">
            <input class="input" data-autofocus value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          </Field>
          <Field label="ڕۆڵ">
            <Segmented
              value={role}
              onChange={setRole}
              options={[
                { value: 'cashier', label: 'کاشێر' },
                { value: 'manager', label: 'بەڕێوەبەر' },
              ]}
            />
          </Field>
        </div>
        <Field label="ڕەنگ">
          <div class="swatches">
            {USER_COLORS.map((c) => (
              <button type="button" key={c} style={{ background: c }} class={color === c ? 'active' : ''} onClick={() => setColor(c)} />
            ))}
          </div>
        </Field>
        {!user && <PinFields pin={pin} setPin={setPin} pin2={pin2} setPin2={setPin2} />}
        {role === 'manager' ? (
          <div class="banner info" style={{ borderRadius: 12 }}>
            بەڕێوەبەر هەموو دەسەڵاتەکانی هەیە، ڕێکخستن دەگۆڕێت و ڕێگە بە کاشێر دەدات.
          </div>
        ) : (
          <>
            <div class="row wrap">
              <span class="label">ئامادەکراو:</span>
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  class="btn soft sm"
                  onClick={() => {
                    setPerms({ ...p.perms });
                    setMaxDiscount(p.maxDiscountPercent);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div class="perm-grid">
              {PERMISSIONS.map((p) => (
                <label key={p.key} class={`perm-item ${perms[p.key] ? 'on' : ''}`}>
                  <input type="checkbox" checked={!!perms[p.key]} onChange={() => toggle(p.key)} />
                  <div>
                    <b>{p.label}</b>
                    <div class="hint">{p.hint}</div>
                  </div>
                </label>
              ))}
            </div>
            {perms.discount && (
              <Field label="زۆرترین ڕێژەی داشکاندن بێ PINی بەڕێوەبەر">
                <div class="row">
                  <input class="input num" style={{ width: 100 }} type="number" min={0} max={100} value={maxDiscount} onInput={(e) => setMaxDiscount(Math.min(100, Math.max(0, Math.round(Number((e.target as HTMLInputElement).value) || 0))))} />
                  <span class="muted">%</span>
                </div>
              </Field>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function PinDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    const problem = pinProblem(pin, pin2);
    if (problem) return toast(problem, 'error');
    setBusy(true);
    try {
      await changePin(user.id, pin, actor());
      await reloadCurrentUser();
      toast(`PINی «${user.name}» گۆڕدرا`, 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={`PINی نوێ بۆ «${user.name}»`}
      icon={<KeyRound size={22} color="var(--orange)" />}
      size="narrow"
      onClose={onClose}
      footer={
        <>
          <button class="btn primary lg" disabled={busy} onClick={() => void save()}>
            {busy ? <Spinner /> : 'گۆڕین'}
          </button>
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
        </>
      }
    >
      <PinFields pin={pin} setPin={setPin} pin2={pin2} setPin2={setPin2} />
    </Dialog>
  );
}
