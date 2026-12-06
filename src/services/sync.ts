import { signal } from '@preact/signals';

export interface SyncState {
  state: 'off' | 'ok' | 'waiting' | 'error' | 'busy';
  pending: number;
  lastAt: number | null;
  message: string;
}

export const syncState = signal<SyncState>({ state: 'off', pending: 0, lastAt: null, message: 'ناردن بۆ مۆبایل کوژاوەیە' });

let started = false;

/** Starts the cloud sync loop when the manager has turned it on. Loaded lazily. */
export function startSync(): void {
  if (started) return;
  started = true;
  void import('./syncEngine').then((m) => m.startSyncEngine()).catch(() => {
    syncState.value = { ...syncState.value, state: 'error', message: 'بەشی ناردن بار نەبوو' };
  });
}
