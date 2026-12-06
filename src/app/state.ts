import { computed, signal } from '@preact/signals';
import { DEFAULT_SETTINGS, getMeta, mergeSettings, setMeta, tracking } from '../db/db';
import type { Settings, Shift, User } from '../db/types';
import type { Approval } from '../db/types';
import { businessDateOf } from '../core/businessDay';
import { configureSound } from '../services/sound';

export const settings = signal<Settings>(DEFAULT_SETTINGS);
export const initialized = signal<boolean | null>(null);
export const currentUser = signal<User | null>(null);
/** The cashier to return to after a manager steps in. */
export const returnUser = signal<User | null>(null);
export const openShift = signal<Shift | null>(null);
export const online = signal<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
export const updateReady = signal(false);
export const clockWarning = signal<string | null>(null);
export const now = signal(Date.now());

/** Chrome's "install app" offer, kept so the settings page can show an install button. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
export const installPrompt = signal<InstallPromptEvent | null>(null);

export const businessDate = computed(() => businessDateOf(now.value, settings.value.schedule));
export const isManager = computed(() => currentUser.value?.role === 'manager');

export async function loadSettings(): Promise<Settings> {
  const stored = await getMeta<Settings>('settings');
  const merged = mergeSettings(DEFAULT_SETTINGS, stored);
  settings.value = merged;
  applySettingsSideEffects(merged);
  return merged;
}

export async function saveSettings(next: Settings): Promise<void> {
  await setMeta('settings', next);
  settings.value = next;
  applySettingsSideEffects(next);
}

export async function updateSettings(patch: (s: Settings) => Settings): Promise<void> {
  await saveSettings(patch(structuredClone(settings.value)));
}

function applySettingsSideEffects(s: Settings): void {
  // Record changes for the cloud from the very first write once sync is on.
  tracking.active = s.sync.enabled && !!s.sync.firebase;
  configureSound(s.sound.enabled, s.sound.volume);
  const dark = s.theme === 'dark' || (s.theme === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

// ---------- Toasts ----------

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'warning';
  text: string;
}
export const toasts = signal<Toast[]>([]);
let toastId = 0;

const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();

export function toast(text: string, kind: Toast['kind'] = 'info', ms = 3200): void {
  // The same message again only restarts its timer instead of stacking up.
  const same = toasts.value.find((x) => x.text === text && x.kind === kind);
  const t = same ?? { id: ++toastId, kind, text };
  if (same) clearTimeout(toastTimers.get(same.id));
  else toasts.value = [...toasts.value, t].slice(-3);
  toastTimers.set(
    t.id,
    setTimeout(() => {
      toastTimers.delete(t.id);
      toasts.value = toasts.value.filter((x) => x.id !== t.id);
    }, ms),
  );
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

// ---------- Confirm dialog ----------

export interface ConfirmRequest {
  title: string;
  text: string;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}
export const confirmRequest = signal<ConfirmRequest | null>(null);

export function confirmAction(title: string, text: string, opts: { confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    confirmRequest.value = { title, text, ...opts, resolve };
  });
}

// ---------- Manager approval ----------

export interface ApprovalRequest {
  action: string;
  label: string;
  resolve: (a: Approval | null) => void;
}
export const approvalRequest = signal<ApprovalRequest | null>(null);
