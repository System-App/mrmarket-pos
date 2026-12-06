import Dexie from 'dexie';
import { signal } from '@preact/signals';
import { sha256Hex } from '../core/crypto';
import { addDays, ymdOf } from '../core/dates';
import { BACKUP_EXTENSION, buildBackup } from '../db/backup';
import { db, newId, setMeta, getMeta, type HandleRow } from '../db/db';
import { businessDateOf } from '../core/businessDay';
import { settings } from '../app/state';
import { sounds } from './sound';

export interface TargetStatus {
  key: string;
  label: string;
  state: 'ok' | 'needs-permission' | 'error';
  lastAt: number | null;
  error: string | null;
}

export interface BackupStatus {
  state: 'ok' | 'warn' | 'error' | 'none' | 'busy';
  lastAt: number | null;
  message: string;
  targets: TargetStatus[];
}

export const backupStatus = signal<BackupStatus>({ state: 'none', lastAt: null, message: 'هیچ شوێنێکی باک-ئەپ دیاری نەکراوە', targets: [] });
export const fsSupported = typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

export const LATEST_NAME = `MRMarket-latest${BACKUP_EXTENSION}`;
const DAILY_RE = /^MRMarket-(\d{4}-\d{2}-\d{2})\.mrbackup$/;

let dirty = true;
let running: Promise<boolean> | null = null;
const targetState = new Map<string, TargetStatus>();

Dexie.on('storagemutated', () => {
  dirty = true;
});

export async function listTargets(): Promise<HandleRow[]> {
  return db.handles.toArray();
}

async function permissionOf(h: FileSystemDirectoryHandle): Promise<PermissionState> {
  try {
    return (await h.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  } catch {
    return 'denied';
  }
}

/** Asks the manager to choose a folder. Must be called from a click. */
export async function addTarget(): Promise<HandleRow | null> {
  if (!fsSupported) return null;
  const handle = await window.showDirectoryPicker!({ id: 'mrmarket-backup', mode: 'readwrite', startIn: 'documents' });
  const perm = await handle.requestPermission?.({ mode: 'readwrite' });
  if (perm && perm !== 'granted') throw new Error('ڕێگەی نووسین لەو فۆڵدەرە نەدرا');
  const existing = await db.handles.toArray();
  for (const row of existing) {
    if (await row.handle.isSameEntry(handle)) return row;
  }
  const row: HandleRow = { key: newId(), handle, label: handle.name, addedAt: Date.now() };
  await db.handles.put(row);
  dirty = true;
  await refreshStatus();
  return row;
}

export async function removeTarget(key: string): Promise<void> {
  await db.handles.delete(key);
  targetState.delete(key);
  await refreshStatus();
}

/** Re-grants access after Chrome restarts. Must be called from a click. */
export async function reconnectTargets(): Promise<void> {
  for (const row of await listTargets()) {
    if ((await permissionOf(row.handle)) !== 'granted') {
      try {
        await row.handle.requestPermission?.({ mode: 'readwrite' });
      } catch {
        /* the manager may decline; the status shows it */
      }
    }
  }
  dirty = true;
  await runBackup('manual');
}

async function writeVerified(dir: FileSystemDirectoryHandle, name: string, bytes: Uint8Array, expectedHash: string): Promise<void> {
  const file = await dir.getFileHandle(name, { create: true });
  // Chrome writes to a temporary file and swaps it in only on close(),
  // so a power cut mid-write cannot damage the previous backup.
  const w = await file.createWritable();
  await w.write(bytes as unknown as FileSystemWriteChunkType);
  await w.close();
  const back = new Uint8Array(await (await file.getFile()).arrayBuffer());
  if ((await sha256Hex(back)) !== expectedHash) throw new Error('فایلی نووسراو لەگەڵ باک-ئەپەکە ناگونجێت');
}

/** Keeps the newest daily files and one file per month, deleting only our own daily files. */
export function filesToPrune(names: string[], keepDaily: number, keepMonthly: number): string[] {
  const dailies = names
    .map((n) => ({ n, d: DAILY_RE.exec(n)?.[1] }))
    .filter((x): x is { n: string; d: string } => !!x.d)
    .sort((a, b) => b.d.localeCompare(a.d));
  const keep = new Set(dailies.slice(0, keepDaily).map((x) => x.n));
  const months = new Map<string, string>();
  for (const x of dailies) {
    const m = x.d.slice(0, 7);
    if (!months.has(m)) months.set(m, x.n); // newest file of each month
  }
  [...months.values()].slice(0, keepMonthly).forEach((n) => keep.add(n));
  return dailies.filter((x) => !keep.has(x.n)).map((x) => x.n);
}

async function prune(dir: FileSystemDirectoryHandle): Promise<void> {
  const names: string[] = [];
  for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
  const { keepDaily, keepMonthly } = settings.value.backup;
  for (const n of filesToPrune(names, keepDaily, keepMonthly)) {
    try {
      await dir.removeEntry(n);
    } catch {
      /* keep going; pruning is best effort */
    }
  }
}

function describeError(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotFoundError') return 'فۆڵدەر یان فلاشەکە نەدۆزرایەوە';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'ڕێگەی نووسین نییە';
  if (name === 'QuotaExceededError') return 'شوێن نەماوە';
  return e instanceof Error ? e.message : String(e);
}

export async function refreshStatus(): Promise<void> {
  const rows = await listTargets();
  const lastAt = (await getMeta<number>('lastBackupAt')) ?? null;
  const targets: TargetStatus[] = [];
  for (const row of rows) {
    const perm = await permissionOf(row.handle);
    const prev = targetState.get(row.key);
    targets.push({
      key: row.key,
      label: row.label,
      state: perm !== 'granted' ? 'needs-permission' : prev?.state === 'error' ? 'error' : 'ok',
      lastAt: prev?.lastAt ?? null,
      error: prev?.error ?? null,
    });
  }
  let state: BackupStatus['state'] = 'ok';
  let message = 'باک-ئەپ ئامادەیە';
  if (targets.length === 0) {
    state = 'none';
    message = 'هیچ شوێنێکی باک-ئەپ دیاری نەکراوە';
  } else if (targets.some((t) => t.state === 'error')) {
    state = 'error';
    message = targets.find((t) => t.state === 'error')!.error ?? 'باک-ئەپ سەرکەوتوو نەبوو';
  } else if (targets.some((t) => t.state === 'needs-permission')) {
    state = 'warn';
    message = 'ڕێگەی نووسین لە فۆڵدەری باک-ئەپ پێویستە';
  } else if (lastAt && Date.now() - lastAt > 2 * 60 * 60_000 && dirty) {
    state = 'warn';
    message = 'ماوەیەکە باک-ئەپ نەکراوە';
  }
  backupStatus.value = { state, lastAt, message, targets };
}

export type BackupReason = 'interval' | 'shift' | 'manual' | 'update' | 'restore' | 'startup';

/** Writes the backup to every folder. Returns true when at least one copy was written and verified. */
export function runBackup(reason: BackupReason): Promise<boolean> {
  if (running) return running;
  running = (async () => {
    const rows = await listTargets();
    if (rows.length === 0) {
      await refreshStatus();
      return false;
    }
    backupStatus.value = { ...backupStatus.value, state: 'busy', message: 'باک-ئەپ دەکرێت…' };
    const { bytes } = await buildBackup();
    const hash = await sha256Hex(bytes);
    const day = businessDateOf(Date.now(), settings.value.schedule);
    let okCount = 0;
    for (const row of rows) {
      const st: TargetStatus = { key: row.key, label: row.label, state: 'ok', lastAt: null, error: null };
      try {
        if ((await permissionOf(row.handle)) !== 'granted') {
          st.state = 'needs-permission';
          targetState.set(row.key, st);
          continue;
        }
        await writeVerified(row.handle, LATEST_NAME, bytes, hash);
        await writeVerified(row.handle, `MRMarket-${day}${BACKUP_EXTENSION}`, bytes, hash);
        await prune(row.handle);
        st.lastAt = Date.now();
        okCount++;
      } catch (e) {
        st.state = 'error';
        st.error = describeError(e);
      }
      targetState.set(row.key, st);
    }
    if (okCount > 0) {
      dirty = false;
      await setMeta('lastBackupAt', Date.now());
      await setMeta('lastBackupReason', reason);
    }
    await refreshStatus();
    if (backupStatus.value.state === 'error') sounds.warn();
    return okCount > 0;
  })().finally(() => {
    running = null;
  });
  return running;
}

export async function downloadBackup(): Promise<void> {
  const { bytes } = await buildBackup();
  const blob = new Blob([bytes as BlobPart], { type: 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `MRMarket-${ymdOf(new Date())}${BACKUP_EXTENSION}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function startBackupScheduler(): void {
  void refreshStatus();
  setInterval(() => {
    const minutes = settings.value.backup.intervalMinutes;
    void (async () => {
      const lastAt = (await getMeta<number>('lastBackupAt')) ?? 0;
      if (dirty && Date.now() - lastAt >= minutes * 60_000) await runBackup('interval');
      else await refreshStatus();
    })();
  }, 60_000);
}

/** Used by the scheduler of daily files when the business day changes. */
export function yesterdayOf(day: string): string {
  return addDays(day, -1);
}
