import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { audit } from '../../../db/common';
import { db } from '../../../db/db';
import type { Settings } from '../../../db/types';
import { actor } from '../../session';
import { errorMessage, settings, toast, updateSettings } from '../../state';
import { Spinner } from '../../components/ui';

/** Records a settings change in the audit log. */
export async function auditSettings(summary: string, data?: unknown): Promise<void> {
  await db.transaction('rw', [db.audit, db.outbox], () => audit(actor(), 'settings_change', summary, data));
}

/**
 * Edits a copy of one part of the settings; "save" writes it back and logs it.
 * `pick` reads the part, `apply` puts an edited part back into the settings.
 */
export function useSettingsDraft<T>(pick: (s: Settings) => T, apply: (s: Settings, part: T) => Settings, label: string) {
  const [draft, setDraft] = useState<T>(() => structuredClone(pick(settings.value)));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(pick(settings.value));
  async function save(validate?: (d: T) => string | null): Promise<boolean> {
    const err = validate?.(draft);
    if (err) {
      toast(err, 'error');
      return false;
    }
    setBusy(true);
    try {
      await updateSettings((s) => apply(s, structuredClone(draft)));
      await auditSettings(`ڕێکخستنی «${label}» گۆڕدرا`);
      toast('پاشەکەوت کرا', 'success');
      return true;
    } catch (e) {
      toast(errorMessage(e), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }
  function reset() {
    setDraft(structuredClone(pick(settings.value)));
  }
  return { draft, setDraft, dirty, busy, save, reset };
}

export function SaveBar({ dirty, busy, onSave, onReset }: { dirty: boolean; busy: boolean; onSave: () => void; onReset: () => void }) {
  if (!dirty) return null;
  return (
    <div class="save-bar">
      <span class="grow">گۆڕانکاری پاشەکەوت نەکراوە هەیە</span>
      <button class="btn soft" onClick={onReset} disabled={busy}>
        پاشگەزبوونەوە
      </button>
      <button class="btn primary" onClick={onSave} disabled={busy}>
        {busy ? <Spinner /> : 'پاشەکەوت'}
      </button>
    </div>
  );
}

export function Section({ title, hint, children, icon }: { title: ComponentChildren; hint?: ComponentChildren; children: ComponentChildren; icon?: ComponentChildren }) {
  return (
    <section class="card set-section">
      <div class="set-head">
        {icon}
        <div class="grow">
          <h3>{title}</h3>
          {hint && <div class="hint">{hint}</div>}
        </div>
      </div>
      <div class="set-body">{children}</div>
    </section>
  );
}

/** A labelled row with a control on the end side. */
export function SetRow({ label, hint, children }: { label: ComponentChildren; hint?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="set-row">
      <div class="grow">
        <div class="set-label">{label}</div>
        {hint && <div class="hint">{hint}</div>}
      </div>
      <div class="set-control">{children}</div>
    </div>
  );
}
