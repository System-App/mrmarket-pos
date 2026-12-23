import Dexie, { type Table } from 'dexie';
import { DEFAULT_SCHEDULE } from '../core/businessDay';
import type {
  AuditEntry,
  Barcode,
  Category,
  Customer,
  DebtTx,
  HeldCart,
  OutboxEntry,
  Product,
  ReturnDoc,
  Sale,
  Settings,
  Shift,
  StockCount,
  StockMove,
  StockReceipt,
  User,
} from './types';

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface HandleRow {
  key: string;
  handle: FileSystemDirectoryHandle;
  label: string;
  addedAt: number;
}

export const SCHEMA_VERSION = 1;

export class MRDatabase extends Dexie {
  meta!: Table<MetaRow, string>;
  users!: Table<User, string>;
  categories!: Table<Category, string>;
  products!: Table<Product, string>;
  barcodes!: Table<Barcode, string>;
  sales!: Table<Sale, string>;
  returns!: Table<ReturnDoc, string>;
  stockMoves!: Table<StockMove, string>;
  receipts!: Table<StockReceipt, string>;
  customers!: Table<Customer, string>;
  debtTx!: Table<DebtTx, string>;
  shifts!: Table<Shift, string>;
  held!: Table<HeldCart, string>;
  counts!: Table<StockCount, string>;
  audit!: Table<AuditEntry, number>;
  outbox!: Table<OutboxEntry, number>;
  handles!: Table<HandleRow, string>;

  constructor(name: string) {
    super(name);
    this.version(SCHEMA_VERSION).stores({
      meta: 'key',
      users: 'id, role, active',
      categories: 'id, order',
      products: 'id, nameNorm, categoryId, quick, updatedAt',
      barcodes: 'code, productId',
      sales: 'id, &number, businessDate, createdAt, shiftId, userId, customerId',
      returns: 'id, &number, saleId, businessDate, createdAt, shiftId',
      stockMoves: 'id, productId, at, type, refId',
      receipts: 'id, &number, at, businessDate',
      customers: 'id, nameNorm, phone, cardCode, active',
      debtTx: 'id, customerId, at, businessDate, shiftId, refId, type',
      shifts: 'id, &number, status, openedAt, businessDate',
      held: 'id, createdAt',
      counts: 'id, status, createdAt',
      audit: '++seq, at, userId, action',
      outbox: '++seq, sent',
      handles: 'key',
    });
  }
}

/** Tables copied into backups and the cloud. Outbox and file handles stay local. */
export const DATA_TABLES = [
  'meta',
  'users',
  'categories',
  'products',
  'barcodes',
  'sales',
  'returns',
  'stockMoves',
  'receipts',
  'customers',
  'debtTx',
  'shifts',
  'held',
  'counts',
  'audit',
] as const;
export type DataTable = (typeof DATA_TABLES)[number];

/** Meta keys that belong to this laptop only and are never restored onto another. */
export const LOCAL_META_KEYS = new Set([
  'deviceId',
  'lastBackupAt',
  'lastBackupReason',
  'lastBackupError',
  'syncCursor',
  'syncState',
  'syncBase',
  'syncHashes',
  'syncFullDay',
  'syncUid',
  'currentCart',
]);

/** Writes to the outbox are switched on while cloud sync is enabled. */
export const tracking = { active: false };

export let db = new MRDatabase(__DB_NAMESPACE__);

/** Used only by tests to get a fresh database. */
export function resetDatabaseForTests(name: string): MRDatabase {
  db = new MRDatabase(name);
  return db;
}

export const DEFAULT_SETTINGS: Settings = {
  market: { name: 'MR Market', address: '', phone: '', footer: 'سوپاس بۆ سەردانتان' },
  schedule: DEFAULT_SCHEDULE,
  reminders: { closeMinutesBefore: 30 },
  sale: { kgRoundStep: 0, allowNegativeStock: true, summarySeconds: 4 },
  stock: { deadDays: 30, expiryWarnDays: 7, shoppingDays: 14 },
  debt: { warnPercent: 80 },
  security: { autoLockMinutes: 5 },
  sound: { enabled: true, volume: 0.6 },
  theme: 'light',
  printing: { enabled: false, paperWidth: 80, printByDefault: true, showLogo: true },
  backup: { intervalMinutes: 10, keepDaily: 30, keepMonthly: 12 },
  sync: { enabled: false, firebase: null, storeId: 'main', deviceEmail: '', managerUid: '' },
  scanner: { maxAvgGap: 35, resetGap: 60 },
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Fills missing keys from defaults, so settings saved by an older version stay valid. */
export function mergeSettings<T>(defaults: T, stored: unknown): T {
  if (!isPlainObject(defaults) || !isPlainObject(stored)) return (stored === undefined ? defaults : (stored as T));
  const out: Record<string, unknown> = { ...defaults };
  for (const [k, v] of Object.entries(stored)) {
    const d = (defaults as Record<string, unknown>)[k];
    out[k] = isPlainObject(d) && isPlainObject(v) ? mergeSettings(d, v) : v;
  }
  return out as T;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const row = await db.meta.get(key);
  return row?.value as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
  // Shared settings travel to the cloud like any other change; laptop-only keys stay here.
  if (tracking.active && !LOCAL_META_KEYS.has(key)) {
    await db.outbox.add({ at: Date.now(), table: 'meta', op: 'put', key, row: { key, value }, sent: 0 });
  }
}

/** Next number of a counter (sales, returns, shifts...). Must run inside a transaction that includes `meta`. */
export async function nextNumber(counter: string): Promise<number> {
  const key = `counter:${counter}`;
  const row = await db.meta.get(key);
  const next = ((row?.value as number | undefined) ?? 0) + 1;
  await db.meta.put({ key, value: next });
  return next;
}

export function newId(): string {
  return crypto.randomUUID();
}
