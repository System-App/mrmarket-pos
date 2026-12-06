import { useState } from 'preact/hooks';
import { ArrowDown, ArrowUp, LayoutGrid, Pencil, Plus, Trash2 } from 'lucide-preact';
import { createCategory, deleteCategory, reorderCategories, updateCategory } from '../../../db/categories';
import type { Category } from '../../../db/types';
import { actor } from '../../session';
import { confirmAction, errorMessage, toast } from '../../state';
import { allProducts, catalogVersion, categories, loadCatalog } from '../../catalog';
import { PALETTE, PRODUCT_ICONS, ProductIcon } from '../../icons';
import { Dialog, Field, Spinner } from '../../components/ui';
import { Section } from './common';

export function CategoriesSettings() {
  catalogVersion.value;
  const list = categories.value;
  const counts = new Map<string, number>();
  for (const p of allProducts()) if (p.categoryId) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
  const [editing, setEditing] = useState<Category | 'new' | null>(null);

  async function move(i: number, d: number) {
    const ids = list.map((c) => c.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await reorderCategories(ids);
      await loadCatalog();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  async function remove(c: Category) {
    const n = counts.get(c.id) ?? 0;
    const ok = await confirmAction('سڕینەوەی پۆل', n ? `${n} کاڵا لەم پۆلەدان؛ بێ پۆل دەبن. دڵنیایت؟` : `پۆلی «${c.name}» دەسڕدرێتەوە.`, { danger: true, confirmLabel: 'سڕینەوە' });
    if (!ok) return;
    try {
      await deleteCategory(c.id, actor());
      await loadCatalog();
      toast('سڕایەوە', 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }

  return (
    <>
      <Section title="پۆلەکانی کاڵا" hint="ڕیزبەندی پۆلەکان لە شاشەی فرۆشتندا بەم شێوەیەیە." icon={<LayoutGrid size={22} color="var(--orange)" />}>
        <div class="card" style={{ overflow: 'hidden' }}>
          {list.map((c, i) => (
            <div key={c.id} class="list-item">
              <span class="stat-icon" style={{ background: c.color, color: '#fff' }}>
                <ProductIcon name={c.icon} size={20} />
              </span>
              <div class="grow">
                <b>{c.name}</b>
                <div class="hint">{counts.get(c.id) ?? 0} کاڵا</div>
              </div>
              <button class="btn ghost icon sm" disabled={i === 0} onClick={() => void move(i, -1)} aria-label="بەرزکردنەوە">
                <ArrowUp size={18} />
              </button>
              <button class="btn ghost icon sm" disabled={i === list.length - 1} onClick={() => void move(i, 1)} aria-label="نزمکردنەوە">
                <ArrowDown size={18} />
              </button>
              <button class="btn soft sm" onClick={() => setEditing(c)}>
                <Pencil size={16} />
              </button>
              <button class="btn ghost sm" onClick={() => void remove(c)} aria-label="سڕینەوە">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
        <div>
          <button class="btn primary" onClick={() => setEditing('new')}>
            <Plus size={18} /> پۆلی نوێ
          </button>
        </div>
      </Section>
      {editing && <CategoryEditor category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function CategoryEditor({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? 'shopping-basket');
  const [color, setColor] = useState(category?.color ?? PALETTE[0]);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (category) await updateCategory(category.id, { name, icon, color }, actor());
      else await createCategory({ name, icon, color }, actor());
      await loadCatalog();
      toast('پاشەکەوت کرا', 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={category ? 'دەستکاری پۆل' : 'پۆلی نوێ'}
      onClose={onClose}
      footer={
        <>
          <button class="btn primary lg" disabled={busy || !name.trim()} onClick={() => void save()}>
            {busy ? <Spinner /> : 'پاشەکەوت'}
          </button>
          <button class="btn soft" onClick={onClose}>
            پاشگەزبوونەوە
          </button>
        </>
      }
    >
      <div class="col" style={{ gap: 14 }}>
        <div class="row">
          <span class="stat-icon" style={{ background: color, color: '#fff', width: 52, height: 52 }}>
            <ProductIcon name={icon} size={26} />
          </span>
          <div class="grow">
            <Field label="ناو">
              <input class="input" data-autofocus value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
            </Field>
          </div>
        </div>
        <div class="swatches">
          {PALETTE.map((c) => (
            <button type="button" key={c} style={{ background: c }} class={color === c ? 'active' : ''} onClick={() => setColor(c)} />
          ))}
        </div>
        <div class="icon-pick">
          {Object.keys(PRODUCT_ICONS).map((n) => (
            <button type="button" key={n} class={icon === n ? 'active' : ''} onClick={() => setIcon(n)}>
              <ProductIcon name={n} size={20} />
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
