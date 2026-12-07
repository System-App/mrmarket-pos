// The manager's phone: reads the summaries the laptop writes. Never writes.
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, type Auth, type User } from 'firebase/auth';
import {
  doc,
  getDocFromCache,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  type DocumentData,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import type { CloudDay, CloudSnapshot, CloudTrend } from '../services/cloudSummary';
import { parseConnectionCode, type ConnectionInfo } from '../core/phoneCode';

export type PhoneConfig = ConnectionInfo;

const KEY = 'mrm-phone-config';

/** Reads the code shown on the laptop (Settings → Mobile). */
export function parsePhoneCode(text: string): PhoneConfig | null {
  return parseConnectionCode(text);
}

export function loadConfig(): PhoneConfig | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as PhoneConfig) : null;
  } catch {
    return null;
  }
}

export function saveConfig(c: PhoneConfig | null): void {
  if (c) localStorage.setItem(KEY, JSON.stringify(c));
  else localStorage.removeItem(KEY);
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let fs: Firestore | null = null;
let appKey = '';

export function connect(c: PhoneConfig): { auth: Auth; fs: Firestore } {
  const key = `${c.projectId}|${c.apiKey}`;
  if (app && auth && fs && appKey === key) return { auth, fs };
  app = initializeApp({ apiKey: c.apiKey, authDomain: c.authDomain, projectId: c.projectId, appId: c.appId }, 'mrmarket-phone');
  try {
    auth = initializeAuth(app, { persistence: indexedDBLocalPersistence });
  } catch {
    auth = getAuth(app);
  }
  // The last reports stay on the phone, so they open without internet too.
  fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentSingleTabManager(undefined) }) });
  appKey = key;
  return { auth, fs };
}

export async function disconnect(): Promise<void> {
  if (auth) await signOut(auth).catch(() => undefined);
  if (app) await deleteApp(app).catch(() => undefined);
  app = auth = fs = null;
  appKey = '';
}

export function watchUser(c: PhoneConfig, cb: (u: User | null) => void): () => void {
  return onAuthStateChanged(connect(c).auth, cb);
}

export async function login(c: PhoneConfig, email: string, password: string): Promise<void> {
  try {
    await signInWithEmailAndPassword(connect(c).auth, email.trim(), password);
  } catch (e) {
    const code = (e as { code?: string })?.code ?? '';
    if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) throw new Error('ئیمەیڵ یان وشەی نهێنی هەڵەیە');
    if (/too-many-requests/.test(code)) throw new Error('هەوڵی زۆر درا، کەمێک چاوەڕێ بکە');
    if (/network/.test(code)) throw new Error('ئینتەرنێت نییە');
    throw new Error((e as Error)?.message ?? String(e));
  }
}

export async function logout(): Promise<void> {
  if (auth) await signOut(auth);
}

export interface StoreState {
  lastPushAt: number | null;
  laptopAt: number | null;
  businessDate: string;
  market: string;
  appVersion: string;
}

export interface Fetched<T> {
  data: T | null;
  /** True when the server could not be reached and the saved copy was used. */
  offline: boolean;
}

async function read(path: string[], c: PhoneConfig): Promise<Fetched<DocumentData>> {
  const { fs } = connect(c);
  const ref = doc(fs, 'stores', c.storeId, ...path);
  try {
    const snap = await getDocFromServer(ref);
    return { data: snap.exists() ? snap.data() : null, offline: false };
  } catch (e) {
    const code = (e as { code?: string })?.code ?? '';
    if (/permission-denied/.test(code)) throw new Error('ئەم هەژمارە ڕێگەی خوێندنەوەی نییە. لە ڕێکخستنی لاپتۆپ UIDی مۆبایل بنووسە و یاساکان نوێ بکەرەوە.');
    try {
      const snap = await getDocFromCache(ref);
      return { data: snap.exists() ? snap.data() : null, offline: true };
    } catch {
      return { data: null, offline: true };
    }
  }
}

function millis(v: unknown): number | null {
  const t = v as Timestamp | undefined;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : typeof v === 'number' ? v : null;
}

export async function readState(c: PhoneConfig): Promise<Fetched<StoreState>> {
  const r = await read([], c);
  if (!r.data) return { data: null, offline: r.offline };
  const d = r.data;
  return { offline: r.offline, data: { lastPushAt: millis(d.lastPushAt), laptopAt: millis(d.laptopAt), businessDate: String(d.businessDate ?? ''), market: String(d.market ?? 'MR Market'), appVersion: String(d.appVersion ?? '') } };
}

export async function readDay(c: PhoneConfig, date: string): Promise<Fetched<CloudDay>> {
  const r = await read(['days', date], c);
  return { data: (r.data as CloudDay | null) ?? null, offline: r.offline };
}

export async function readSnapshot(c: PhoneConfig): Promise<Fetched<CloudSnapshot>> {
  const r = await read(['snap', 'current'], c);
  return { data: (r.data as CloudSnapshot | null) ?? null, offline: r.offline };
}

export async function readTrend(c: PhoneConfig): Promise<Fetched<CloudTrend>> {
  const r = await read(['snap', 'trend'], c);
  return { data: (r.data as CloudTrend | null) ?? null, offline: r.offline };
}
