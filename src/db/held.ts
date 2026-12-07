import { db } from './db';
import { put, remove } from './common';
import type { CartLine } from './types';

/** Parks a cart so another customer can be served first. */
export async function holdCart(lines: CartLine[], user: { id: string; name: string }): Promise<void> {
  await db.transaction('rw', [db.held, db.outbox], () =>
    put(db.held, { id: crypto.randomUUID(), createdAt: Date.now(), userId: user.id, userName: user.name, label: '', lines }),
  );
}

export async function dropHeld(id: string): Promise<void> {
  await db.transaction('rw', [db.held, db.outbox], () => remove(db.held, id));
}
