import { useEffect, useState } from 'preact/hooks';
import { CircleCheck, CircleX, Info, ShieldCheck, TriangleExclamationPoint } from 'lucide-preact';
import { db } from '../../db/db';
import type { User } from '../../db/types';
import { verifyUserPin, lockRemainingMs } from '../../db/users';
import { approvalRequest, confirmRequest, toasts } from '../state';
import { Avatar, Dialog, PinEntry } from './ui';
import { sounds } from '../../services/sound';

export function ToastHost() {
  return (
    <div class="toasts" aria-live="polite">
      {toasts.value.map((t) => (
        <div key={t.id} class={`toast ${t.kind}`}>
          {t.kind === 'success' ? <CircleCheck size={20} /> : t.kind === 'error' ? <CircleX size={20} /> : t.kind === 'warning' ? <TriangleExclamationPoint size={20} /> : <Info size={20} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

export function ConfirmHost() {
  const req = confirmRequest.value;
  if (!req) return null;
  const close = (ok: boolean) => {
    confirmRequest.value = null;
    req.resolve(ok);
  };
  return (
    <Dialog
      title={req.title}
      size="narrow"
      onClose={() => close(false)}
      footer={
        <>
          <button class="btn soft" onClick={() => close(false)}>
            پاشگەزبوونەوە
          </button>
          <button class={`btn ${req.danger ? 'danger' : 'blue'}`} data-autofocus onClick={() => close(true)}>
            {req.confirmLabel ?? 'بەڵێ'}
          </button>
        </>
      }
    >
      <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{req.text}</p>
    </Dialog>
  );
}

/** Asks a manager for their PIN to approve one action. */
export function ApprovalHost() {
  const req = approvalRequest.value;
  const [managers, setManagers] = useState<User[]>([]);
  const [selected, setSelected] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!req) return;
    setError(null);
    void db.users.toArray().then((all) => {
      const list = all.filter((u) => u.role === 'manager' && u.active);
      setManagers(list);
      setSelected(list.length === 1 ? list[0] : null);
    });
  }, [req]);

  if (!req) return null;
  const close = () => {
    approvalRequest.value = null;
    req.resolve(null);
  };

  async function submit(pin: string) {
    if (!selected || !req) return;
    const wait = lockRemainingMs(selected.id);
    if (wait > 0) {
      setError(`چاوەڕێ بکە ${Math.ceil(wait / 1000)} چرکە`);
      return;
    }
    setBusy(true);
    const ok = await verifyUserPin(selected, pin);
    setBusy(false);
    if (!ok) {
      sounds.error();
      setError('PIN هەڵەیە');
      return;
    }
    approvalRequest.value = null;
    req.resolve({ action: req.action, byId: selected.id, byName: selected.name, at: Date.now() });
  }

  return (
    <Dialog title="ڕێگەپێدانی بەڕێوەبەر" icon={<ShieldCheck size={24} color="var(--orange)" />} size="narrow" onClose={close}>
      <p style={{ marginTop: 0 }} class="muted">
        بۆ «{req.label}» ڕێگەپێدانی بەڕێوەبەر پێویستە.
      </p>
      {managers.length > 1 && (
        <div class="row wrap" style={{ marginBottom: 10, justifyContent: 'center' }}>
          {managers.map((m) => (
            <button key={m.id} class={`btn sm ${selected?.id === m.id ? 'blue' : 'soft'}`} onClick={() => setSelected(m)}>
              <Avatar name={m.name} color={m.color} size={24} /> {m.name}
            </button>
          ))}
        </div>
      )}
      {selected ? (
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <PinEntry onSubmit={submit} busy={busy} error={error} />
        </div>
      ) : (
        <p class="muted" style={{ textAlign: 'center' }}>
          بەڕێوەبەرێک هەڵبژێرە
        </p>
      )}
    </Dialog>
  );
}
