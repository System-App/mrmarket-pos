// Cloud copy for the manager's phone (Firebase Auth + Firestore).
//
// The laptop is the only writer. Every change is recorded in the local outbox
// in the same transaction as the change itself (see db/common.ts put/remove).
// This engine sends the outbox in batches whose document id is the first
// outbox number, so a batch that is sent twice simply overwrites itself. A full
// compressed copy of all data is uploaded once per business day; together with
// the batches after it, the cloud is a complete emergency backup. The phone
// only reads three small summary documents plus one document per day.
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import Dexie from 'dexie';
import { sha256Hex } from '../core/crypto';
import { buildBackup, parseBackup, restoreEnvelope } from '../db/backup';
import { db, getMeta, setMeta, tracking } from '../db/db';
import { repairCounters, verifyIntegrity } from '../db/integrity';
import type { FirebaseWebConfig, OutboxEntry, Product, Settings } from '../db/types';
import { businessDateOf } from '../core/businessDay';
import { addDays } from '../core/dates';
import { settings } from '../app/state';
import { backupStatus } from './backupService';
import { buildDay, buildSnapshot, buildTrend } from './cloudSummary';
import { syncState } from './sync';

const CHUNK = 700_000; // bytes per Firestore document (limit is 1 MiB)
const BATCH_ROWS = 400;
const KEEP_FULL = 3;
const HEARTBEAT_MS = 10 * 60_000;

interface Fb {
  app: FirebaseApp;
  auth: Auth;
  fs: Firestore;
  key: string;
  mod: {
    app: typeof import('firebase/app');
    auth: typeof import('firebase/auth');
    fs: typeof import('firebase/firestore');
  };
}

let fb: Fb | null = null;

function configKey(c: FirebaseWebConfig): string {
  return `${c.projectId}|${c.apiKey}`;
}

/** Firebase for a config, created once (a new config replaces the old app). */
export async function firebaseFor(config: FirebaseWebConfig): Promise<Fb> {
  const key = configKey(config);
  if (fb && fb.key === key) return fb;
  const [appMod, authMod, fsMod] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
  if (fb) await appMod.deleteApp(fb.app).catch(() => undefined);
  const app = appMod.initializeApp(
    { apiKey: config.apiKey, authDomain: config.authDomain || `${config.projectId}.firebaseapp.com`, projectId: config.projectId, appId: config.appId, storageBucket: config.storageBucket, messagingSenderId: config.messagingSenderId },
    'mrmarket',
  );
  const auth = authMod.initializeAuth(app, { persistence: authMod.indexedDBLocalPersistence });
  const fs = fsMod.initializeFirestore(app, { localCache: fsMod.memoryLocalCache() });
  fb = { app, auth, fs, key, mod: { app: appMod, auth: authMod, fs: fsMod } };
  return fb;
}

/** Waits until Firebase has restored any saved sign-in. */
async function currentUser(f: Fb) {
  await f.auth.authStateReady();
  return f.auth.currentUser;
}

export async function signInLaptop(config: FirebaseWebConfig, email: string, password: string): Promise<string> {
  const f = await firebaseFor(config);
  try {
    const cred = await f.mod.auth.signInWithEmailAndPassword(f.auth, email.trim(), password);
    await setMeta('syncUid', cred.user.uid);
    return cred.user.uid;
  } catch (e) {
    throw new Error(authMessage(e));
  }
}

export async function signOutLaptop(): Promise<void> {
  const c = settings.value.sync.firebase;
  if (!c) return;
  const f = await firebaseFor(c);
  await f.mod.auth.signOut(f.auth);
}

export async function laptopAccount(): Promise<{ uid: string; email: string | null } | null> {
  const c = settings.value.sync.firebase;
  if (!c) return null;
  const u = await currentUser(await firebaseFor(c));
  return u ? { uid: u.uid, email: u.email } : null;
}

function authMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return 'ئیمەیڵ یان وشەی نهێنی هەڵەیە';
  if (/too-many-requests/.test(code)) return 'هەوڵی زۆر درا، چەند خولەکێک چاوەڕێ بکە';
  if (/network/.test(code)) return 'ئینتەرنێت نییە';
  if (/api-key|invalid-api-key|configuration/.test(code)) return 'زانیاریی Firebase هەڵەیە (apiKey)';
  if (/operation-not-allowed/.test(code)) return 'لە Firebase ـدا Email/Password چالاک نەکراوە';
  return (e as Error)?.message ?? String(e);
}

function storeRef(f: Fb, storeId: string, ...path: string[]) {
  return f.mod.fs.doc(f.fs, 'stores', storeId, ...path);
}

/** Writes a small test document; proves sign-in, rules and network together. */
export async function testConnection(): Promise<void> {
  const s = settings.value.sync;
  if (!s.firebase) throw new Error('سەرەتا زانیاریی Firebase بنووسە');
  const f = await firebaseFor(s.firebase);
  const u = await currentUser(f);
  if (!u) throw new Error('لاپتۆپ نەچووەتە ژوورەوە');
  try {
    await withTimeout(f.mod.fs.setDoc(storeRef(f, s.storeId, 'probe', 'laptop'), { at: f.mod.fs.serverTimestamp(), laptopAt: Date.now() }), 20_000);
  } catch (e) {
    const code = (e as { code?: string })?.code ?? '';
    if (/permission-denied/.test(code)) throw new Error('ڕێگە نییە: یاساکانی Firestore (Rules) بە دروستی دانەنراون');
    if (/not-found/.test(code)) throw new Error('Firestore Database هێشتا دروست نەکراوە');
    throw new Error((e as Error)?.message ?? String(e));
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('کاتی پەیوەندی تەواو بوو (ئینتەرنێت لاوازە)')), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const pad = (n: number) => String(n).padStart(12, '0');

// ---------------------------------------------------------------- push loop

interface SyncBase {
  key: string; // project + store the base was uploaded to
  seq: number; // last outbox number contained in the full copy
  id: string;
  at: number;
}

let running = false;
let timer: ReturnType<typeof setInterval> | null = null;
let lastHeartbeat = 0;
const lastHash = new Map<string, string>();
// Summaries are rebuilt only after local data changed (or the day changed).
let dataChanged = true;
let summaryDay = '';
let trendAt = 0;
let trendDay = '';
let trendCache: Awaited<ReturnType<typeof buildTrend>> | null = null;
Dexie.on('storagemutated', () => {
  dataChanged = true;
});

export function startSyncEngine(): void {
  if (timer) return;
  void refreshPending();
  timer = setInterval(() => void syncNow(), 60_000);
  window.addEventListener('online', () => void syncNow());
  setTimeout(() => void syncNow(), 5_000);
}

async function refreshPending(): Promise<number> {
  const pending = await db.outbox.count();
  syncState.value = { ...syncState.value, pending };
  return pending;
}

/** One sync round. Safe to call any time; overlapping calls are ignored. */
export async function syncNow(force = false): Promise<void> {
  const s = settings.value;
  if (!s.sync.enabled || !s.sync.firebase) {
    syncState.value = { state: 'off', pending: 0, lastAt: syncState.value.lastAt, message: 'ناردن بۆ مۆبایل کوژاوەیە' };
    return;
  }
  if (running) return;
  if (!navigator.onLine && !force) {
    syncState.value = { ...syncState.value, state: 'waiting', message: 'چاوەڕێی ئینتەرنێت' };
    await refreshPending();
    return;
  }
  running = true;
  try {
    const f = await firebaseFor(s.sync.firebase);
    const user = await currentUser(f);
    if (!user) {
      syncState.value = { ...syncState.value, state: 'error', message: 'لاپتۆپ نەچووەتە ژوورەوەی Firebase' };
      return;
    }
    syncState.value = { ...syncState.value, state: 'busy', message: 'دەنێردرێت…' };
    const today = businessDateOf(Date.now(), s.schedule);
    let wrote = await ensureBase(f, s, today);
    wrote = (await pushBatches(f, s)) || wrote;
    wrote = (await pushSummaries(f, s, today, force)) || wrote;
    if (wrote || force || Date.now() - lastHeartbeat > HEARTBEAT_MS) {
      await withTimeout(
        f.mod.fs.setDoc(
          storeRef(f, s.sync.storeId),
          { lastPushAt: f.mod.fs.serverTimestamp(), laptopAt: Date.now(), businessDate: today, market: s.market.name, appVersion: __APP_VERSION__, uid: user.uid },
          { merge: true },
        ),
        30_000,
      );
      lastHeartbeat = Date.now();
    }
    const pending = await refreshPending();
    syncState.value = { state: 'ok', pending, lastAt: Date.now(), message: 'هەموو شتێک گەیشتووە' };
  } catch (e) {
    const code = (e as { code?: string })?.code ?? '';
    const message = /permission-denied/.test(code) ? 'ڕێگە نییە (یاساکانی Firestore)' : /unavailable|network|timeout/i.test(code + String((e as Error)?.message)) ? 'ئینتەرنێت لاوازە، دواتر دەنێردرێت' : String((e as Error)?.message ?? e);
    syncState.value = { ...syncState.value, state: /ئینتەرنێت/.test(message) ? 'waiting' : 'error', message };
    await refreshPending();
  } finally {
    running = false;
  }
}

/** Uploads a full copy when none exists for this project, and once per business day. */
async function ensureBase(f: Fb, s: Settings, today: string): Promise<boolean> {
  const key = `${f.key}|${s.sync.storeId}`;
  const base = await getMeta<SyncBase>('syncBase');
  const fullDay = await getMeta<string>('syncFullDay');
  if (base && base.key === key && fullDay === today) return false;
  const { bytes, outboxSeq } = await buildBackup();
  const id = `f${today.replaceAll('-', '')}-${pad(outboxSeq)}`;
  const hash = await sha256Hex(bytes);
  const chunks = Math.ceil(bytes.length / CHUNK);
  for (let i = 0; i < chunks; i++) {
    const part = bytes.subarray(i * CHUNK, (i + 1) * CHUNK);
    await withTimeout(f.mod.fs.setDoc(storeRef(f, s.sync.storeId, 'full', id, 'chunks', String(i).padStart(4, '0')), { i, data: f.mod.fs.Bytes.fromUint8Array(part) }), 120_000);
  }
  // The head document is written last: a copy without it is incomplete and ignored.
  await withTimeout(
    f.mod.fs.setDoc(storeRef(f, s.sync.storeId, 'full', id), { createdAt: Date.now(), businessDate: today, seq: outboxSeq, chunks, size: bytes.length, sha256: hash, appVersion: __APP_VERSION__ }),
    60_000,
  );
  await setMeta('syncBase', { key, seq: outboxSeq, id, at: Date.now() } satisfies SyncBase);
  await setMeta('syncFullDay', today);
  // Everything up to the copy is in the cloud now.
  await db.outbox.where('seq').belowOrEqual(outboxSeq).delete();
  await pruneFull(f, s.sync.storeId);
  return true;
}

async function pruneFull(f: Fb, storeId: string): Promise<void> {
  const { collection, query, orderBy, getDocs, writeBatch } = f.mod.fs;
  const snap = await getDocs(query(collection(f.fs, 'stores', storeId, 'full'), orderBy('createdAt', 'desc')));
  const old = snap.docs.slice(KEEP_FULL);
  for (const d of old) {
    const chunks = await getDocs(collection(f.fs, 'stores', storeId, 'full', d.id, 'chunks'));
    const batch = writeBatch(f.fs);
    chunks.docs.forEach((c) => batch.delete(c.ref));
    batch.delete(d.ref);
    await withTimeout(batch.commit(), 60_000);
  }
  // Batches older than the oldest kept full copy are no longer needed.
  const kept = snap.docs.slice(0, KEEP_FULL);
  const oldestSeq = kept.length ? Math.min(...kept.map((d) => Number(d.get('seq') ?? 0))) : 0;
  if (oldestSeq > 0) {
    const stale = await getDocs(query(collection(f.fs, 'stores', storeId, 'batches'), f.mod.fs.where('to', '<=', oldestSeq)));
    for (let i = 0; i < stale.docs.length; i += 400) {
      const batch = writeBatch(f.fs);
      stale.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await withTimeout(batch.commit(), 60_000);
    }
  }
}

/** Sends waiting outbox rows in compressed batches. */
async function pushBatches(f: Fb, s: Settings): Promise<boolean> {
  let wrote = false;
  for (let round = 0; round < 25; round++) {
    let rows = await db.outbox.orderBy('seq').limit(BATCH_ROWS).toArray();
    if (rows.length === 0) break;
    let payload = await gzip(new TextEncoder().encode(JSON.stringify(rows)));
    while (payload.length > CHUNK && rows.length > 1) {
      rows = rows.slice(0, Math.ceil(rows.length / 2));
      payload = await gzip(new TextEncoder().encode(JSON.stringify(rows)));
    }
    const from = rows[0].seq!;
    const to = rows[rows.length - 1].seq!;
    await withTimeout(
      f.mod.fs.setDoc(storeRef(f, s.sync.storeId, 'batches', `b${pad(from)}`), { from, to, count: rows.length, at: Date.now(), data: f.mod.fs.Bytes.fromUint8Array(payload) }),
      60_000,
    );
    await db.outbox.where('seq').between(from, to, true, true).delete();
    wrote = true;
  }
  return wrote;
}

/** Writes the phone's documents when their content changed. */
async function pushSummaries(f: Fb, s: Settings, today: string, force: boolean): Promise<boolean> {
  if (!force && !dataChanged && summaryDay === today) return false;
  dataChanged = false;
  summaryDay = today;
  if (force || !trendCache || Date.now() - trendAt > 15 * 60_000 || trendDay !== today) {
    trendCache = await buildTrend(today);
    trendAt = Date.now();
    trendDay = today;
  }
  const cats = new Map((await db.categories.toArray()).map((c) => [c.id, c.name]));
  const categoryName = (p: Product | undefined) => (p?.categoryId ? cats.get(p.categoryId) ?? 'بێ پۆل' : 'بێ پۆل');
  const b = backupStatus.value;
  const docs: [string[], unknown][] = [
    [['days', today], await buildDay(today, s, categoryName)],
    [['days', addDays(today, -1)], await buildDay(addDays(today, -1), s, categoryName)],
    [['snap', 'current'], await buildSnapshot(today, s, { state: b.state, lastAt: b.lastAt, message: b.message })],
    [['snap', 'trend'], trendCache],
  ];
  const batch = f.mod.fs.writeBatch(f.fs);
  const changed: [string, string][] = [];
  for (const [path, data] of docs) {
    const json = JSON.stringify(data);
    const k = path.join('/');
    if (!force && lastHash.get(k) === json) continue;
    batch.set(storeRef(f, s.sync.storeId, ...path), { ...(data as object), updatedAt: f.mod.fs.serverTimestamp() });
    changed.push([k, json]);
  }
  if (changed.length === 0) return false;
  await withTimeout(batch.commit(), 60_000);
  for (const [k, json] of changed) lastHash.set(k, json);
  return true;
}

// ---------------------------------------------------------------- enable / disable

/** Turns sync on: from now on every change is recorded for the cloud. */
export async function enableSync(): Promise<void> {
  tracking.active = true;
  await syncNow(true);
}

/** Turns sync off and drops the queue (a fresh full copy is sent when it is turned on again). */
export async function disableSync(): Promise<void> {
  tracking.active = false;
  await db.outbox.clear();
  await setMeta('syncBase', null);
  await setMeta('syncFullDay', null);
  lastHash.clear();
  await refreshPending();
}

// ---------------------------------------------------------------- restore

export interface CloudCopyInfo {
  id: string;
  createdAt: number;
  businessDate: string;
  batches: number;
}

/** Downloads the newest full copy plus later batches and replaces all local data. */
export async function restoreFromCloud(config: FirebaseWebConfig, storeId: string, onProgress: (text: string) => void): Promise<CloudCopyInfo> {
  const f = await firebaseFor(config);
  if (!(await currentUser(f))) throw new Error('سەرەتا بچۆ ژوورەوە');
  const { collection, query, orderBy, limit, getDocs, getDocsFromServer, where } = f.mod.fs;
  onProgress('گەڕان بۆ نوێترین کۆپی…');
  const heads = await getDocsFromServer(query(collection(f.fs, 'stores', storeId, 'full'), orderBy('createdAt', 'desc'), limit(KEEP_FULL)));
  for (const head of heads.docs) {
    const meta = head.data() as { chunks: number; seq: number; sha256: string; createdAt: number; businessDate: string };
    onProgress('داگرتنی کۆپی تەواو…');
    const chunkDocs = await getDocs(query(collection(f.fs, 'stores', storeId, 'full', head.id, 'chunks'), orderBy('i')));
    if (chunkDocs.size !== meta.chunks) continue; // incomplete copy: try an older one
    const parts = chunkDocs.docs.map((d) => (d.get('data') as { toUint8Array(): Uint8Array }).toUint8Array());
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) bytes.set(p, (at += p.length) - p.length);
    if ((await sha256Hex(bytes)) !== meta.sha256) continue;
    const env = await parseBackup(bytes);

    onProgress('داگرتنی گۆڕانکارییەکانی دوای کۆپییەکە…');
    const batches = await getDocs(query(collection(f.fs, 'stores', storeId, 'batches'), where('to', '>', meta.seq), orderBy('to')));
    const entries: OutboxEntry[] = [];
    for (const b of batches.docs) {
      const raw = await gunzip((b.get('data') as { toUint8Array(): Uint8Array }).toUint8Array());
      for (const e of JSON.parse(new TextDecoder().decode(raw)) as OutboxEntry[]) if ((e.seq ?? 0) > meta.seq) entries.push(e);
    }
    entries.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

    onProgress('دانانی داتاکان…');
    const wasTracking = tracking.active;
    tracking.active = false;
    try {
      await restoreEnvelope(env);
      await applyEntries(entries);
      await repairCounters();
      await verifyIntegrity();
    } finally {
      tracking.active = wasTracking;
    }
    // This laptop now sends a fresh full copy on its first sync.
    await setMeta('syncBase', null);
    await setMeta('syncFullDay', null);
    return { id: head.id, createdAt: meta.createdAt, businessDate: meta.businessDate, batches: batches.size };
  }
  throw new Error('هیچ کۆپییەکی تەواو لە Firebase نەدۆزرایەوە');
}

const TABLES = new Set(['meta', 'users', 'categories', 'products', 'barcodes', 'sales', 'returns', 'stockMoves', 'receipts', 'customers', 'debtTx', 'shifts', 'held', 'counts', 'audit']);

async function applyEntries(entries: OutboxEntry[]): Promise<void> {
  const tables = [...TABLES].map((t) => db.table(t));
  await db.transaction('rw', tables, async () => {
    for (const e of entries) {
      if (!TABLES.has(e.table)) continue;
      const t = db.table(e.table);
      if (e.op === 'delete') await t.delete(e.table === 'audit' ? Number(e.key) : e.key);
      else if (e.row) await t.put(e.row);
    }
  });
}
