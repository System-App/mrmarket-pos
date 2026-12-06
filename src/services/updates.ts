import { registerSW } from 'virtual:pwa-register';
import { updateReady } from '../app/state';
import { runBackup } from './backupService';

let updateSW: ((reload?: boolean) => Promise<void>) | null = null;

/** The laptop app is told about new versions but never switches on its own. */
export function startUpdateWatch(): void {
  if (!('serviceWorker' in navigator)) return;
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateReady.value = true;
    },
    onRegisteredSW(_url, reg) {
      // Look for a new version every hour while online.
      if (reg) setInterval(() => navigator.onLine && void reg.update(), 60 * 60_000);
    },
  });
}

/** Backs up first, then switches to the new version and reloads. */
export async function applyUpdate(): Promise<void> {
  await runBackup('update');
  await updateSW?.(true);
}
