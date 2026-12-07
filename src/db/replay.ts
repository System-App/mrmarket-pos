import { DATA_TABLES, db } from './db';
import type { OutboxEntry } from './types';

const TABLES = new Set<string>(DATA_TABLES);

/** Applies recorded changes (from the cloud batches) in order, in one transaction. */
export async function applyOutboxEntries(entries: OutboxEntry[]): Promise<number> {
  const sorted = [...entries].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  let applied = 0;
  await db.transaction('rw', [...TABLES].map((t) => db.table(t)), async () => {
    for (const e of sorted) {
      if (!TABLES.has(e.table)) continue;
      const t = db.table(e.table);
      if (e.op === 'delete') await t.delete(e.table === 'audit' ? Number(e.key) : e.key);
      else if (e.row) await t.put(e.row);
      applied++;
    }
  });
  return applied;
}
