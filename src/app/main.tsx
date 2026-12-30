import '../styles/app.css';
import { render } from 'preact';
import { effect } from '@preact/signals';
import { App, DuplicateWindow } from './App';
import { initialized, installPrompt, loadSettings, now, online, clockWarning, settings, toast, updateSettings, type InstallPromptEvent } from './state';
import { isInitialized } from '../db/users';
import { addNewCategories } from '../db/categories';
import { optionsForSpeed, scanner, speedForMeasured } from '../services/scanner';
import { installTouchKeyboardPolicy } from '../services/touchKeyboard';
import { justUpdated, startUpdateWatch } from '../services/updates';
import { db } from '../db/db';
import { lookupBarcode } from './catalog';
import { parseCustomerCard } from '../core/barcode';
import { formatDateTime } from '../core/dates';
import { installStylePx } from './stylePx';

installStylePx();

async function holdSingleInstance(): Promise<boolean> {
  // Two windows writing at once could confuse the cart and the cash count.
  if (!('locks' in navigator)) return true;
  return new Promise((resolve) => {
    void navigator.locks.request(`${__DB_NAMESPACE__}:main-window`, { ifAvailable: true }, (lock) => {
      resolve(!!lock);
      return lock ? new Promise<void>(() => {}) : undefined;
    });
  });
}

async function checkClock(): Promise<void> {
  const last = await db.sales.orderBy('createdAt').last();
  if (last && Date.now() < last.createdAt - 5 * 60_000) {
    clockWarning.value = `کاتژمێری لاپتۆپەکە دواکەوتووە: دوایین فرۆشتن لە ${formatDateTime(last.createdAt)} بووە. تکایە کاتی ویندۆز ڕاست بکەرەوە.`;
  } else {
    clockWarning.value = null;
  }
}

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;
  const removeBoot = () => document.getElementById('boot')?.remove();

  if (!(await holdSingleInstance())) {
    removeBoot();
    render(<DuplicateWindow />, root);
    return;
  }

  try {
    await navigator.storage?.persist?.();
  } catch {
    /* the browser may refuse; backups still protect the data */
  }

  await db.open();
  initialized.value = await isInitialized();
  await loadSettings();
  // Categories that came with an update reach a shop already in use, once.
  if (initialized.value) await addNewCategories().catch(() => undefined);
  // The scanner speed follows the settings, also when changed on the scanner test screen.
  effect(() => scanner.configure(optionsForSpeed(settings.value.scanner)));
  // What counts as a code already in the system, so a slow scanner's scan of it
  // is still taken; and the speed setting follows a slower scanner by itself.
  scanner.isKnownCode = (code) => lookupBarcode(code) !== null || parseCustomerCard(code) !== null;
  scanner.onSlowScanner = (avg, max) => {
    const learned = speedForMeasured(avg, max);
    const now = settings.value.scanner;
    if (!learned || (learned.maxAvgGap <= now.maxAvgGap && learned.resetGap <= now.resetGap)) return;
    void updateSettings((x) => ({
      ...x,
      scanner: { maxAvgGap: Math.max(learned.maxAvgGap, now.maxAvgGap), resetGap: Math.max(learned.resetGap, now.resetGap) },
    })).catch(() => undefined);
  };
  scanner.attach();
  // The touch keyboard comes up only when a person taps a text field.
  installTouchKeyboardPolicy();
  startUpdateWatch();
  if (justUpdated()) toast(`سیستەمەکە نوێ کرایەوە (وەشانی ${__APP_VERSION__}). هەموو داتاکان وەک خۆیانن.`, 'success', 8000);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt.value = e as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => (installPrompt.value = null));
  window.addEventListener('online', () => (online.value = true));
  window.addEventListener('offline', () => (online.value = false));
  setInterval(() => (now.value = Date.now()), 15_000);
  void checkClock();
  setInterval(() => void checkClock(), 5 * 60_000);

  removeBoot();
  render(<App />, root);
}

void boot().catch((e) => {
  document.getElementById('boot')?.remove();
  const box = document.createElement('div');
  box.style.cssText = 'padding:40px;font-family:Vazirmatn,sans-serif;direction:rtl';
  const h = document.createElement('h2');
  h.textContent = 'هەڵەیەک ڕوویدا لە کاتی کردنەوەی سیستەمەکە';
  const p = document.createElement('p');
  p.textContent = String(e?.message ?? e);
  const p2 = document.createElement('p');
  p2.textContent = 'تکایە پەنجەرەکە دابخە و دووبارە بیکەرەوە. داتاکانت پارێزراون.';
  box.append(h, p, p2);
  document.getElementById('app')!.replaceChildren(box);
});
