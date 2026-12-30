import { cleanText, normalizeForSearch } from '../core/text';
import { db, getMeta, newId, setMeta } from './db';
import { audit, fail, put, remove, SYSTEM_ACTOR, type Actor } from './common';
import type { Category } from './types';

/**
 * Categories that came with a system update. A new shop gets them at setup;
 * a shop already in use gets them once, on the first start of the update.
 * `also` lists other names for the same thing, so a category the manager
 * already made himself is not added a second time.
 */
export const NEW_CATEGORIES: (Omit<Category, 'id' | 'order'> & { also: string[] })[] = [
  { name: 'دایبی منداڵان', icon: 'baby', color: '#C9557F', also: ['دایب', 'دایبی', 'پامپەرز'] },
  { name: 'بابەتی مجەمیدە', icon: 'snowflake', color: '#2E86DE', also: ['مجەمیدە', 'مەجمەدە', 'بەستوو'] },
  { name: 'بابەتی قوتوو', icon: 'cylinder', color: '#B5562C', also: ['قوتوو', 'قووتوو'] },
];

/** Names already offered, so a category the manager deletes stays deleted. */
export const OFFERED_KEY = 'categoriesOffered';

const PREFIX = normalizeForSearch('بابەتی');
function categoryKey(name: string): string {
  let k = normalizeForSearch(name);
  if (k.startsWith(PREFIX + ' ')) k = k.slice(PREFIX.length + 1);
  return k.replace(/\s+/g, '');
}
const OTHER = categoryKey('هی تر');

/**
 * Adds the categories of {@link NEW_CATEGORIES} the shop has not been offered
 * yet, after the existing ones; "هی تر" stays last when it was last.
 * Never renames, moves or touches products. Returns the names added.
 */
export async function addNewCategories(): Promise<string[]> {
  const added: string[] = [];
  await db.transaction('rw', [db.categories, db.meta, db.audit, db.outbox], async () => {
    const offered = (await getMeta<string[]>(OFFERED_KEY)) ?? [];
    const todo = NEW_CATEGORIES.filter((c) => !offered.includes(c.name));
    if (todo.length === 0) return;
    const all = await db.categories.toArray();
    const have = new Set(all.map((c) => categoryKey(c.name)));
    let order = Math.max(0, ...all.map((c) => c.order));
    const last = all.find((c) => c.order === order);
    for (const c of todo) {
      if ([c.name, ...c.also].some((n) => have.has(categoryKey(n)))) continue;
      const cat: Category = { id: newId(), name: c.name, icon: c.icon, color: c.color, order: ++order };
      await put(db.categories, cat);
      await audit(SYSTEM_ACTOR, 'category_change', `پۆلی «${c.name}» زیاد کرا (نوێکردنەوەی سیستەم)`, { categoryId: cat.id });
      added.push(c.name);
    }
    if (added.length && last && categoryKey(last.name) === OTHER) await put(db.categories, { ...last, order: ++order });
    await setMeta(OFFERED_KEY, [...offered, ...todo.map((c) => c.name)]);
  });
  return added;
}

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
