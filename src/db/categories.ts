import { cleanText } from '../core/text';
import { db, newId } from './db';
import { audit, fail, put, remove, type Actor } from './common';
import type { Category } from './types';

export interface CategoryInput {
  name: string;
  icon: string;
  color: string;
}

export async function createCategory(input: CategoryInput, actor: Actor): Promise<Category> {
  const name = cleanText(input.name);
  if (!name) fail('name', 'ناوی پۆل پێویستە');
  let cat!: Category;
  await db.transaction('rw', [db.categories, db.audit, db.outbox], async () => {
    const all = await db.categories.toArray();
    if (all.some((c) => c.name === name)) fail('duplicate', 'پۆلێک بەم ناوە هەیە');
    cat = { id: newId(), name, icon: input.icon, color: input.color, order: Math.max(0, ...all.map((c) => c.order)) + 1 };
    await put(db.categories, cat);
    await audit(actor, 'category_change', `پۆلی «${name}» زیاد کرا`, { categoryId: cat.id });
  });
  return cat;
}

export async function updateCategory(id: string, input: CategoryInput, actor: Actor): Promise<void> {
  const name = cleanText(input.name);
  if (!name) fail('name', 'ناوی پۆل پێویستە');
  await db.transaction('rw', [db.categories, db.audit, db.outbox], async () => {
    const c = await db.categories.get(id);
    if (!c) fail('missing', 'پۆل نەدۆزرایەوە');
    const all = await db.categories.toArray();
    if (all.some((x) => x.id !== id && x.name === name)) fail('duplicate', 'پۆلێک بەم ناوە هەیە');
    await put(db.categories, { ...c, name, icon: input.icon, color: input.color });
    if (c.name !== name) await audit(actor, 'category_change', `پۆلی «${c.name}» ناوی گۆڕدرا بۆ «${name}»`, { categoryId: id });
  });
}

/** Deletes a category; its products move to "no category". Returns how many moved. */
export async function deleteCategory(id: string, actor: Actor): Promise<number> {
  let moved = 0;
  await db.transaction('rw', [db.categories, db.products, db.audit, db.outbox], async () => {
    const c = await db.categories.get(id);
    if (!c) fail('missing', 'پۆل نەدۆزرایەوە');
    const products = await db.products.where('categoryId').equals(id).toArray();
    const now = Date.now();
    for (const p of products) await put(db.products, { ...p, categoryId: null, updatedAt: now });
    moved = products.length;
    await remove(db.categories, id);
    await audit(actor, 'category_change', `پۆلی «${c.name}» سڕایەوە (${moved} کاڵا)`, { categoryId: id, moved });
  });
  return moved;
}

/** Saves a new order (ids from first to last). */
export async function reorderCategories(ids: string[]): Promise<void> {
  await db.transaction('rw', [db.categories, db.outbox], async () => {
    for (let i = 0; i < ids.length; i++) {
      const c = await db.categories.get(ids[i]);
      if (c && c.order !== i + 1) await put(db.categories, { ...c, order: i + 1 });
    }
  });
}
