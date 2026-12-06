import { sha256Hex } from '../core/crypto';
import { DATA_TABLES, LOCAL_META_KEYS, SCHEMA_VERSION, db, type DataTable, type MetaRow } from './db';
import { repairCounters } from './integrity';

export const BACKUP_FORMAT = 'mrmarket-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_EXTENSION = '.mrbackup';

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  createdAt: number;
  counts: Record<string, number>;
  sha256: string;
  data: Record<DataTable, unknown[]>;
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

/** Reads every data table in one read transaction, so the snapshot is consistent. */
export async function snapshotData(): Promise<Record<DataTable, unknown[]>> {
  return (await snapshotWithSeq()).data;
}

/** Snapshot plus the last outbox number it contains (cloud sync continues after it). */
export async function snapshotWithSeq(): Promise<{ data: Record<DataTable, unknown[]>; outboxSeq: number }> {
  const tables = [...DATA_TABLES.map((t) => db.table(t)), db.outbox];
  return db.transaction('r', tables, async () => {
    const data = {} as Record<DataTable, unknown[]>;
    for (const name of DATA_TABLES) {
      let rows = await db.table(name).toArray();
      if (name === 'meta') rows = (rows as MetaRow[]).filter((r) => !LOCAL_META_KEYS.has(r.key));
      data[name] = rows;
    }
    const last = await db.outbox.orderBy('seq').last();
    return { data, outboxSeq: last?.seq ?? 0 };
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

export async function buildBackup(): Promise<{ bytes: Uint8Array; envelope: Omit<BackupEnvelope, 'data'>; outboxSeq: number }> {
  const { data, outboxSeq } = await snapshotWithSeq();
  const dataJson = JSON.stringify(data);
  const counts: Record<string, number> = {};
  for (const name of DATA_TABLES) counts[name] = data[name].length;
  const head = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    appVersion: __APP_VERSION__,
    createdAt: Date.now(),
    counts,
    sha256: await sha256Hex(dataJson),
  } as const;
  // The data is written last and verbatim, so the checksum covers exactly these bytes.
  const json = `${JSON.stringify(head).slice(0, -1)},"data":${dataJson}}`;
  const bytes = await gzip(new TextEncoder().encode(json));
  return { bytes, envelope: head, outboxSeq };
}

/** Parses and verifies a backup file. Throws BackupError with a Kurdish message if anything is wrong. */
export async function parseBackup(bytes: Uint8Array): Promise<BackupEnvelope> {
  let raw = bytes;
  try {
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) raw = await gunzip(bytes);
  } catch {
    throw new BackupError('فایلەکە تێکچووە (نەتوانرا بکرێتەوە)');
  }
  let parsed: BackupEnvelope;
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new BackupError('فایلەکە باک-ئەپی MR Market نییە یان تێکچووە');
  }
  if (parsed?.format !== BACKUP_FORMAT || typeof parsed.data !== 'object') throw new BackupError('ئەمە فایلی باک-ئەپی MR Market نییە');
  if (parsed.formatVersion > BACKUP_FORMAT_VERSION || parsed.schemaVersion > SCHEMA_VERSION) {
    throw new BackupError('ئەم باک-ئەپە لە وەشانێکی نوێتری سیستەمەکەوە دروست کراوە، سەرەتا سیستەمەکە نوێ بکەرەوە');
  }
  const actual = await sha256Hex(JSON.stringify(parsed.data));
  if (actual !== parsed.sha256) throw new BackupError('کۆدی پشکنینی فایلەکە ناگونجێت، فایلەکە تێکچووە');
  for (const name of DATA_TABLES) {
    const rows = parsed.data[name];
    if (rows !== undefined && !Array.isArray(rows)) throw new BackupError('پێکهاتەی فایلەکە هەڵەیە');
    if ((rows?.length ?? 0) !== (parsed.counts[name] ?? 0)) throw new BackupError('ژمارەی تۆمارەکان لەگەڵ فایلەکە ناگونجێت');
  }
  return migrateEnvelope(parsed);
}

/** Upgrades data written by an older schema. Version 1 is the first; future versions add steps here. */
function migrateEnvelope(env: BackupEnvelope): BackupEnvelope {
  return env;
}

/** Replaces all data with the backup in one transaction. Laptop-only meta keys are kept. */
export async function restoreEnvelope(env: BackupEnvelope): Promise<void> {
  const tables = [...DATA_TABLES.map((t) => db.table(t)), db.outbox];
  await db.transaction('rw', tables, async () => {
    const keepMeta = (await db.meta.toArray()).filter((r) => LOCAL_META_KEYS.has(r.key));
    for (const name of DATA_TABLES) await db.table(name).clear();
    await db.outbox.clear();
    for (const name of DATA_TABLES) {
      const rows = (env.data[name] ?? []) as unknown[];
      const filtered = name === 'meta' ? (rows as MetaRow[]).filter((r) => !LOCAL_META_KEYS.has(r.key)) : rows;
      if (filtered.length) await db.table(name).bulkAdd(filtered);
    }
    for (const r of keepMeta) await db.meta.put(r);
  });
  await repairCounters();
}

export function backupSummary(env: Pick<BackupEnvelope, 'counts'>): { products: number; sales: number; customers: number; users: number } {
  return {
    products: env.counts.products ?? 0,
    sales: env.counts.sales ?? 0,
    customers: env.counts.customers ?? 0,
    users: env.counts.users ?? 0,
  };
}
