import { registerSW } from 'virtual:pwa-register';
import { cart } from '../app/cart';
import { idleMs } from '../app/session';
import { currentUser, initialized, updateReady } from '../app/state';
import { runBackup } from './backupService';

let updateSW: ((reload?: boolean) => Promise<void>) | null = null;
let applying = false;

/** Set just before switching versions, read once after the reload. */
export const UPDATED_FROM_KEY = 'mrm-updated-from';
export const THIS_BUILD = `${__APP_VERSION__}|${__BUILD_TIME__}`;

/** How long the laptop must be untouched before it updates by itself. */
export const QUIET_LOCKED_MS = 60_000; // on the login or lock screen
export const QUIET_SIGNED_IN_MS = 15 * 60_000; // left signed in

export interface UpdateMoment {
  setupDone: boolean;
  signedIn: boolean;
  cartLines: number;
  dialogOpen: boolean;
  idleMs: number;
}

/**
 * A new version is switched in only when nothing can be interrupted: setup
 * finished, the cart empty, no window open, and nobody has touched the laptop
 * for a minute on the login or lock screen (15 minutes when left signed in).
 */
export function canUpdateNow(m: UpdateMoment): boolean {
  if (!m.setupDone || m.cartLines > 0 || m.dialogOpen) return false;
  return m.idleMs >= (m.signedIn ? QUIET_SIGNED_IN_MS : QUIET_LOCKED_MS);
}

/**
 * New versions download in the background and switch in by themselves at a
 * quiet moment (canUpdateNow). The data stays where it is: an update changes
 * the program, not the database.
 */
export function startUpdateWatch(): void {
  if (!('serviceWorker' in navigator)) return;
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateReady.value = true;
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // Look for a new version every 30 minutes, and as soon as the internet is back.
      const check = () => {
        if (navigator.onLine) reg.update().catch(() => undefined);
      };
      setInterval(check, 30 * 60_000);
      window.addEventListener('online', check);
    },
  });
  setInterval(() => {
    if (!updateReady.value || applying) return;
    const moment: UpdateMoment = {
      setupDone: initialized.value === true,
      signedIn: currentUser.value !== null,
      cartLines: cart.value.length,
      dialogOpen: document.querySelector('.overlay') !== null,
      idleMs: idleMs(),
    };
    if (canUpdateNow(moment)) void applyUpdate();
  }, 10_000);
}

/** Backs up first, then switches to the new version and reloads. */
export async function applyUpdate(): Promise<void> {
  if (applying) return;
  applying = true;
  try {
    try {
      await runBackup('update');
    } catch (e) {
      // The update does not touch the data, so a failed backup does not hold it back.
      console.warn('Backup before the update failed', e);
    }
    try {
      localStorage.setItem(UPDATED_FROM_KEY, THIS_BUILD);
    } catch {
      /* only used for the "updated" message */
    }
    await updateSW?.(true);
  } finally {
    applying = false;
  }
}

/** True once, right after the app switched to a new version. */
export function justUpdated(): boolean {
  try {
    const from = localStorage.getItem(UPDATED_FROM_KEY);
    if (from === null) return false;
    localStorage.removeItem(UPDATED_FROM_KEY);
    return from !== THIS_BUILD;
  } catch {
    return false;
  }
}
