import { can, type Permission } from '../core/permissions';
import { audit } from '../db/common';
import { db } from '../db/db';
import { getOpenShift } from '../db/shifts';
import type { Approval, User } from '../db/types';
import { verifyUserPin } from '../db/users';
import { approvalRequest, currentUser, openShift, returnUser, settings } from './state';

export function actor() {
  const u = currentUser.value;
  if (!u) throw new Error('هیچ بەکارهێنەرێک نەچووەتە ژوورەوە');
  return { id: u.id, name: u.name };
}

export async function login(user: User, pin: string): Promise<boolean> {
  if (!user.active) return false;
  const ok = await verifyUserPin(user, pin);
  if (!ok) return false;
  currentUser.value = user;
  returnUser.value = null;
  await db.transaction('rw', [db.audit, db.outbox], () => audit({ id: user.id, name: user.name }, 'login', `${user.name} چووە ژوورەوە`));
  await refreshShift();
  touch();
  return true;
}

export function lock(): void {
  const u = currentUser.value;
  currentUser.value = null;
  returnUser.value = null;
  if (u) void db.transaction('rw', [db.audit, db.outbox], () => audit({ id: u.id, name: u.name }, 'lock', `${u.name} سیستەمەکەی قفڵ کرد`));
}

/** A manager steps in without closing the cashier's session. */
export function stepIn(manager: User): void {
  if (currentUser.value && currentUser.value.id !== manager.id) returnUser.value = currentUser.value;
  currentUser.value = manager;
  touch();
}

export function stepBack(): void {
  if (returnUser.value) {
    currentUser.value = returnUser.value;
    returnUser.value = null;
    touch();
  }
}

export async function refreshShift(): Promise<void> {
  openShift.value = (await getOpenShift()) ?? null;
}

export async function reloadCurrentUser(): Promise<void> {
  const u = currentUser.value;
  if (!u) return;
  const fresh = await db.users.get(u.id);
  if (!fresh || !fresh.active) lock();
  else currentUser.value = fresh;
}

export function has(perm: Permission): boolean {
  return can(currentUser.value, perm);
}

/**
 * Resolves immediately when the current user has the permission.
 * Otherwise asks a manager for their PIN. Resolves with the approval, or
 * null when the user already had the permission; rejects when cancelled.
 */
export function requirePermission(perm: Permission, label: string): Promise<Approval | null> {
  if (has(perm)) return Promise.resolve(null);
  return requestApproval(perm, label);
}

export function requestApproval(action: string, label: string): Promise<Approval | null> {
  return new Promise((resolve, reject) => {
    approvalRequest.value = {
      action,
      label,
      resolve: (a) => (a ? resolve(a) : reject(new Error('cancelled'))),
    };
  });
}

// ---------- Idle auto-lock ----------

let lastActivity = Date.now();
export function touch(): void {
  lastActivity = Date.now();
}

/** Milliseconds since the last tap, click or key. */
export function idleMs(): number {
  return Date.now() - lastActivity;
}

export function startIdleWatch(): void {
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  for (const e of events) window.addEventListener(e, touch, { passive: true, capture: true });
  setInterval(() => {
    const minutes = settings.value.security.autoLockMinutes;
    if (!currentUser.value || minutes <= 0) return;
    if (Date.now() - lastActivity > minutes * 60_000) lock();
  }, 5_000);
}
