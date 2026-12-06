import type { Table } from 'dexie';
import { db } from './db';
import type { AuditEntry } from './types';

export interface Actor {
  id: string;
  name: string;
}

export const SYSTEM_ACTOR: Actor = { id: 'system', name: 'سیستەم' };

/** When cloud sync is on, every write is also queued in the outbox. */
export { tracking } from './db';
import { tracking } from './db';

export class DomainError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export function fail(code: string, message: string): never {
  throw new DomainError(code, message);
}

type Keyed = { id?: string; code?: string; key?: string };

function keyOf(table: string, row: Keyed): string {
  if (table === 'barcodes') return String(row.code);
  if (table === 'meta') return String(row.key);
  return String(row.id);
}

/** Writes a row and queues it for the cloud when sync is active. Call inside a transaction that includes `outbox`. */
export async function put<T extends Keyed>(table: Table<T, string>, row: T): Promise<void> {
  await table.put(row);
  if (tracking.active) {
    await db.outbox.add({ at: Date.now(), table: table.name, op: 'put', key: keyOf(table.name, row), row, sent: 0 });
  }
}

export async function remove<T>(table: Table<T, string>, key: string): Promise<void> {
  await table.delete(key);
  if (tracking.active) {
    await db.outbox.add({ at: Date.now(), table: table.name, op: 'delete', key, sent: 0 });
  }
}

export async function audit(actor: Actor, action: string, summary: string, data?: unknown): Promise<void> {
  const entry: AuditEntry = { at: Date.now(), userId: actor.id, userName: actor.name, action, summary, data };
  const seq = await db.audit.add(entry);
  if (tracking.active) {
    await db.outbox.add({ at: entry.at, table: 'audit', op: 'put', key: String(seq), row: { ...entry, seq }, sent: 0 });
  }
}

export function assertInt(value: number, field: string, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min) fail('invalid', `${field} هەڵەیە`);
}
