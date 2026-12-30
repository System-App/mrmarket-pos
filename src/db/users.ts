import { generateRecoveryKey, hashSecret, isValidPin, isWeakPin, normalizeRecoveryKey, verifySecret, type SecretHash } from '../core/crypto';
import type { PermissionSet } from '../core/permissions';
import { cleanText } from '../core/text';
import { db, DEFAULT_SETTINGS, getMeta, newId, setMeta } from './db';
import { audit, fail, put, type Actor } from './common';
import { NEW_CATEGORIES, OFFERED_KEY } from './categories';
import type { Category, Settings, User } from './types';

export const USER_COLORS = ['#0033A6', '#FD7E03', '#12A150', '#8B3FD9', '#E5383B', '#0E9AA7', '#C2185B', '#5D6D7E'];

export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'خواردنەوە', icon: 'cup-soda', color: '#0E9AA7', order: 1 },
  { name: 'شیرەمەنی', icon: 'milk', color: '#5DADE2', order: 2 },
  { name: 'کێک و شیرینی', icon: 'cake-slice', color: '#C2185B', order: 3 },
  { name: 'چیپس و سووکەخۆراک', icon: 'popcorn', color: '#FD7E03', order: 4 },
  { name: 'چا و قاوە', icon: 'coffee', color: '#8D6E63', order: 5 },
  { name: 'برنج و دانەوێڵە', icon: 'wheat', color: '#D4A017', order: 6 },
  { name: 'کۆنسێرڤ', icon: 'package', color: '#7F8C8D', order: 7 },
  { name: 'پاککەرەوە', icon: 'spray-can', color: '#12A150', order: 8 },
  { name: 'شامپۆ و جوانکاری', icon: 'sparkles', color: '#8B3FD9', order: 9 },
  { name: 'بۆن', icon: 'flower-2', color: '#E91E63', order: 10 },
  { name: 'پلاستیک و پەرداخ', icon: 'cup-soda', color: '#0033A6', order: 11 },
  ...NEW_CATEGORIES.map(({ name, icon, color }, i) => ({ name, icon, color, order: 12 + i })),
  { name: 'هی تر', icon: 'shopping-basket', color: '#5D6D7E', order: 12 + NEW_CATEGORIES.length },
];

export async function isInitialized(): Promise<boolean> {
  return (await getMeta<boolean>('initialized')) === true;
}

export interface SetupInput {
  managerName: string;
  pin: string;
  market: Settings['market'];
  schedule: Settings['schedule'];
}

function checkPin(pin: string): void {
  if (!isValidPin(pin)) fail('pin', 'PIN دەبێت 4 تا 6 ژمارە بێت');
  if (isWeakPin(pin)) fail('pin', 'ئەم PINە زۆر ئاسانە، ژمارەیەکی تر هەڵبژێرە');
}

/** First-run setup. Returns the recovery key, which is shown once and never stored in plain text. */
export async function setupSystem(input: SetupInput): Promise<{ manager: User; recoveryKey: string }> {
  const name = cleanText(input.managerName);
  if (!name) fail('name', 'ناوی بەڕێوەبەر پێویستە');
  checkPin(input.pin);
  if (await isInitialized()) fail('exists', 'سیستەمەکە پێشتر دامەزراوە');

  const now = Date.now();
  const manager: User = {
    id: newId(),
    name,
    role: 'manager',
    pin: await hashSecret(input.pin),
    permissions: {},
    maxDiscountPercent: 100,
    color: USER_COLORS[0],
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  const recoveryKey = generateRecoveryKey();
  const recoveryHash = await hashSecret(normalizeRecoveryKey(recoveryKey));
  const settings: Settings = { ...DEFAULT_SETTINGS, market: input.market, schedule: input.schedule };

  await db.transaction('rw', [db.users, db.meta, db.categories, db.audit, db.outbox], async () => {
    await put(db.users, manager);
    for (const c of DEFAULT_CATEGORIES) await put(db.categories, { ...c, id: newId() });
    await setMeta(OFFERED_KEY, NEW_CATEGORIES.map((c) => c.name));
    await setMeta('settings', settings);
    await setMeta('recovery', recoveryHash);
    await setMeta('installedAt', now);
    await setMeta('initialized', true);
    await audit({ id: manager.id, name }, 'system_setup', 'سیستەمەکە دامەزرا');
  });
  return { manager, recoveryKey };
}

export interface UserInput {
  name: string;
  role: 'manager' | 'cashier';
  permissions: PermissionSet;
  maxDiscountPercent: number;
  color: string;
}

export async function createUser(input: UserInput, pin: string, actor: Actor): Promise<User> {
  const name = cleanText(input.name);
  if (!name) fail('name', 'ناو پێویستە');
  checkPin(pin);
  const now = Date.now();
  const user: User = {
    id: newId(),
    name,
    role: input.role,
    pin: await hashSecret(pin),
    permissions: input.permissions,
    maxDiscountPercent: Math.min(100, Math.max(0, Math.round(input.maxDiscountPercent))),
    color: input.color,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  await db.transaction('rw', [db.users, db.audit, db.outbox], async () => {
    const same = (await db.users.toArray()).find((u) => u.active && u.name === name);
    if (same) fail('duplicate', 'بەکارهێنەرێک بەم ناوە هەیە');
    await put(db.users, user);
    await audit(actor, 'user_create', `بەکارهێنەری «${name}» دروست کرا`, { userId: user.id, role: user.role, permissions: user.permissions });
  });
  return user;
}

export async function updateUser(id: string, input: UserInput, actor: Actor): Promise<void> {
  await db.transaction('rw', [db.users, db.audit, db.outbox], async () => {
    const user = await db.users.get(id);
    if (!user) fail('missing', 'بەکارهێنەر نەدۆزرایەوە');
    if (user.role === 'manager' && input.role !== 'manager') {
      const managers = (await db.users.toArray()).filter((u) => u.role === 'manager' && u.active);
      if (managers.length <= 1) fail('last_manager', 'دەبێت لانیکەم یەک بەڕێوەبەر بمێنێتەوە');
    }
    const next: User = {
      ...user,
      name: cleanText(input.name) || user.name,
      role: input.role,
      permissions: input.permissions,
      maxDiscountPercent: Math.min(100, Math.max(0, Math.round(input.maxDiscountPercent))),
      color: input.color,
      updatedAt: Date.now(),
    };
    await put(db.users, next);
    await audit(actor, 'user_update', `دەسەڵاتەکانی «${next.name}» گۆڕدران`, {
      userId: id,
      before: { role: user.role, permissions: user.permissions, maxDiscountPercent: user.maxDiscountPercent },
      after: { role: next.role, permissions: next.permissions, maxDiscountPercent: next.maxDiscountPercent },
    });
  });
}

export async function setUserActive(id: string, active: boolean, actor: Actor): Promise<void> {
  await db.transaction('rw', [db.users, db.audit, db.outbox], async () => {
    const user = await db.users.get(id);
    if (!user) fail('missing', 'بەکارهێنەر نەدۆزرایەوە');
    if (!active && user.role === 'manager') {
      const managers = (await db.users.toArray()).filter((u) => u.role === 'manager' && u.active);
      if (managers.length <= 1) fail('last_manager', 'دەبێت لانیکەم یەک بەڕێوەبەر بمێنێتەوە');
    }
    await put(db.users, { ...user, active, updatedAt: Date.now() });
    await audit(actor, active ? 'user_activate' : 'user_deactivate', `«${user.name}» ${active ? 'چالاک کرایەوە' : 'ڕاگیرا'}`, { userId: id });
  });
}

export async function changePin(id: string, newPin: string, actor: Actor): Promise<void> {
  checkPin(newPin);
  const pin = await hashSecret(newPin);
  await db.transaction('rw', [db.users, db.audit, db.outbox], async () => {
    const user = await db.users.get(id);
    if (!user) fail('missing', 'بەکارهێنەر نەدۆزرایەوە');
    await put(db.users, { ...user, pin, updatedAt: Date.now() });
    await audit(actor, 'pin_change', `PINی «${user.name}» گۆڕدرا`, { userId: id });
  });
}

// Wrong-PIN lockout lives in memory: 5 wrong tries lock that account for 60 seconds.
const failures = new Map<string, { count: number; until: number }>();
export const LOCK_TRIES = 5;
export const LOCK_MS = 60_000;

export function lockRemainingMs(userId: string, now = Date.now()): number {
  const f = failures.get(userId);
  return f && f.until > now ? f.until - now : 0;
}

export async function verifyUserPin(user: User, pin: string): Promise<boolean> {
  if (lockRemainingMs(user.id) > 0) return false;
  const ok = await verifySecret(pin, user.pin);
  if (ok) {
    failures.delete(user.id);
    return true;
  }
  const f = failures.get(user.id) ?? { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= LOCK_TRIES) {
    f.until = Date.now() + LOCK_MS;
    f.count = 0;
    await db.transaction('rw', [db.audit, db.outbox], () =>
      audit({ id: user.id, name: user.name }, 'pin_lockout', `PINی «${user.name}» ${LOCK_TRIES} جار هەڵە بوو`),
    );
  }
  failures.set(user.id, f);
  return false;
}

/** Resets a manager's PIN using the recovery key from setup. */
export async function resetPinWithRecovery(recoveryKey: string, managerId: string, newPin: string): Promise<boolean> {
  const stored = await getMeta<SecretHash>('recovery');
  if (!stored) return false;
  if (!(await verifySecret(normalizeRecoveryKey(recoveryKey), stored))) return false;
  const user = await db.users.get(managerId);
  if (!user || user.role !== 'manager') return false;
  await changePin(managerId, newPin, { id: user.id, name: user.name });
  await db.transaction('rw', [db.audit, db.outbox], () =>
    audit({ id: user.id, name: user.name }, 'pin_recovery', `PINی «${user.name}» بە کلیلی گەڕاندنەوە گۆڕدرا`),
  );
  return true;
}

/** Replaces the recovery key (the old one stops working). Returns the new key, shown once. */
export async function regenerateRecoveryKey(actor: Actor): Promise<string> {
  const key = generateRecoveryKey();
  const hash = await hashSecret(normalizeRecoveryKey(key));
  await db.transaction('rw', [db.meta, db.audit, db.outbox], async () => {
    await setMeta('recovery', hash);
    await audit(actor, 'recovery_key', 'کلیلی گەڕاندنەوەی نوێ دروست کرا');
  });
  return key;
}
