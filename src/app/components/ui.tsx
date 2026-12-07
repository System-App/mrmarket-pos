import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Delete, X } from 'lucide-preact';
import { formatNumber, formatQty, parseAmount } from '../../core/money';
import { toLatinDigits } from '../../core/text';
import type { Unit } from '../../db/types';

/**
 * An amount in dinars. `sign` puts + or − inside the number (so it reads
 * "−4,500" in right-to-left text too).
 */
export function Money({ value, currency = true, class: cls, sign }: { value: number; currency?: boolean; class?: string; sign?: boolean }) {
  const prefix = sign ? (value > 0 ? '+' : value < 0 ? '−' : '') : '';
  return (
    <span class={cls}>
      <bdi class="num">{prefix + formatNumber(sign ? Math.abs(value) : value)}</bdi>
      {currency && <span> د.ع</span>}
    </span>
  );
}

export function Qty({ milli, unit }: { milli: number; unit: Unit }) {
  return (
    <span>
      <bdi class="num">{formatQty(milli)}</bdi>
      <span> {unit === 'kg' ? 'کیلۆ' : 'دانە'}</span>
    </span>
  );
}

export function Num({ children }: { children: ComponentChildren }) {
  return <bdi class="num">{children}</bdi>;
}

/**
 * First letter of a name for avatars. A lone "ه" looks like the vowel "ە",
 * so it is shown in its joining form (هـ) to read as H.
 */
export function initialOf(name: string): string {
  const c = name.trim().charAt(0) || '؟';
  return c === 'ه' || c === 'ھ' ? 'ه\u200d' : c;
}

export function Avatar({ name, color, size }: { name: string; color: string; size?: number }) {
  const letter = initialOf(name);
  const style = size ? { width: size, height: size, fontSize: size * 0.42, background: color } : { background: color };
  return (
    <span class="avatar" style={style}>
      {letter}
    </span>
  );
}

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      class={`switch ${on ? 'on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: ComponentChildren }[];
  onChange: (v: T) => void;
}) {
  return (
    <div class="segmented" role="tablist">
      {options.map((o) => (
        <button type="button" key={String(o.value)} class={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, error }: { label: ComponentChildren; hint?: ComponentChildren; children: ComponentChildren; error?: string | null }) {
  return (
    <div class="field">
      <label>{label}</label>
      {children}
      {error ? <div class="hint danger-text">{error}</div> : hint ? <div class="hint">{hint}</div> : null}
    </div>
  );
}

export function Empty({ icon, title, text, children }: { icon?: ComponentChildren; title: string; text?: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      {icon && <div class="empty-art">{icon}</div>}
      <div class="empty-title">{title}</div>
      {text && <div class="empty-text">{text}</div>}
      {children}
    </div>
  );
}

/** Open dialogs, oldest first. */
const dialogStack: object[] = [];

/** True while any dialog is open (screens use it to pause their own shortcuts). */
export function dialogOpen(): boolean {
  return dialogStack.length > 0;
}

export function Dialog({
  title,
  onClose,
  children,
  footer,
  size,
  icon,
  closeOnBackdrop = false,
}: {
  title: ComponentChildren;
  onClose?: () => void;
  children: ComponentChildren;
  footer?: ComponentChildren;
  size?: 'narrow' | 'wide' | 'xwide';
  icon?: ComponentChildren;
  closeOnBackdrop?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    // Only the top-most dialog reacts to Escape, so nested dialogs close one at a time.
    const token = {};
    dialogStack.push(token);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || dialogStack[dialogStack.length - 1] !== token) return;
      if (closeRef.current) {
        e.preventDefault();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    // Focus the first field so typing goes into the dialog.
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus], input:not([type=checkbox]), select, textarea');
    first?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = dialogStack.indexOf(token);
      if (i >= 0) dialogStack.splice(i, 1);
    };
  }, []);
  // Dialogs are drawn at the top of the page (a portal), so a dialog opened
  // from inside another dialog is never clipped or covered by its parent.
  return createPortal(
    <div class="overlay" onMouseDown={(e) => closeOnBackdrop && e.target === e.currentTarget && onClose?.()}>
      <div class={`dialog ${size ?? ''}`} ref={ref} role="dialog" aria-modal="true">
        <div class="dialog-head">
          {icon}
          <h2>{title}</h2>
          {onClose && (
            <button type="button" class="btn ghost icon sm" onClick={onClose} aria-label="داخستن">
              <X size={20} />
            </button>
          )}
        </div>
        <div class="dialog-body">{children}</div>
        {footer && <div class="dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Touch number pad. Keys: digits, '00', '000', '.', 'back', 'clear'. */
export function NumPad({ onKey, decimal = false, extra = '000' }: { onKey: (k: string) => void; decimal?: boolean; extra?: '00' | '000' }) {
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3'];
  // Keys never take the focus, so Enter still reaches the field being typed into.
  return (
    <div class="numpad" onMouseDown={(e) => e.preventDefault()}>
      {keys.map((k) => (
        <button type="button" key={k} onClick={() => onKey(k)}>
          {k}
        </button>
      ))}
      <button type="button" onClick={() => onKey(decimal ? '.' : extra)}>
        {decimal ? '.' : extra}
      </button>
      <button type="button" onClick={() => onKey('0')}>
        0
      </button>
      <button type="button" onClick={() => onKey('back')} aria-label="سڕینەوە">
        <Delete size={22} />
      </button>
    </div>
  );
}

export function applyPadKey(current: string, key: string, maxLen = 12): string {
  if (key === 'back') return current.slice(0, -1);
  if (key === 'clear') return '';
  if (key === '.' && current.includes('.')) return current;
  const next = current === '0' && key !== '.' ? key : current + key;
  return next.length > maxLen ? current : next;
}

/** Money field: shows 25,000 while typing, accepts Kurdish digits. */
export function MoneyInput({
  value,
  onChange,
  placeholder,
  large,
  autoFocus,
  onEnter,
  id,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  large?: boolean;
  autoFocus?: boolean;
  onEnter?: () => void;
  id?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, []);
  const text = value === null ? '' : formatNumber(value);
  return (
    <div class="input-wrap">
      <input
        id={id}
        ref={ref}
        class={`input num ${large ? 'lg' : ''}`}
        inputMode="numeric"
        dir="ltr"
        value={text}
        placeholder={placeholder}
        onInput={(e) => {
          const raw = toLatinDigits((e.target as HTMLInputElement).value).replace(/[^\d]/g, '');
          const v = raw === '' ? null : parseAmount(raw);
          onChange(v);
          // Keep the formatted text in place even if the value did not change.
          (e.target as HTMLInputElement).value = v === null ? '' : formatNumber(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      <span class="input-suffix">د.ع</span>
    </div>
  );
}

export function PinDots({ length, filled, shake }: { length: number; filled: number; shake?: boolean }) {
  return (
    <div class={`pin-dots ${shake ? 'shake' : ''}`}>
      {Array.from({ length }, (_, i) => (
        <span key={i} class={i < filled ? 'on' : ''} />
      ))}
    </div>
  );
}

/**
 * PIN entry: on-screen pad plus the physical keyboard (Kurdish digits too).
 * Submits automatically at 6 digits, or with Enter / the OK button for 4-5.
 */
export function PinEntry({ onSubmit, busy, error, autoLength }: { onSubmit: (pin: string) => void; busy?: boolean; error?: string | null; autoLength?: number }) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);
  const pinRef = useRef(pin);

  useEffect(() => {
    if (error) {
      setShake(true);
      pinRef.current = '';
      setPin('');
      const t = setTimeout(() => setShake(false), 400);
      return () => clearTimeout(t);
    }
  }, [error]);

  // Keep the latest props/state in refs so the single window listener (attached
  // synchronously on mount) never sees stale values, even for very fast typing.
  const live = useRef({ busy, onSubmit, autoLength });
  live.current = { busy, onSubmit, autoLength };

  function press(k: string) {
    const { busy: isBusy, onSubmit: submit, autoLength: auto } = live.current;
    if (isBusy) return;
    if (k === 'ok') {
      if (pinRef.current.length >= 4) submit(pinRef.current);
      return;
    }
    const next = applyPadKey(pinRef.current, k, 6);
    pinRef.current = next;
    setPin(next);
    if (next.length === (auto ?? 6)) submit(next);
  }

  // Keyboard digits are held for a moment before they count. A barcode scanner
  // types a whole burst within a few milliseconds; such bursts are thrown away
  // so an accidental scan on this screen can never be taken as a PIN attempt.
  useLayoutEffect(() => {
    let pending: { key: string; at: number }[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const keys = pending;
      pending = [];
      if (keys.length >= 3) {
        const avg = (keys[keys.length - 1].at - keys[0].at) / (keys.length - 1);
        if (avg < 35) return;
      }
      for (const k of keys) press(k.key);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const d = toLatinDigits(e.key);
      if (/^\d$/.test(d)) {
        e.preventDefault();
        pending.push({ key: d, at: e.timeStamp || performance.now() });
        if (timer) clearTimeout(timer);
        timer = setTimeout(flush, 70);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        flush();
        press('back');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        flush();
        press('ok');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (timer) clearTimeout(timer);
    };
  }, []);

  return (
    <div style={{ width: 300 }}>
      <PinDots length={6} filled={pin.length} shake={shake} />
      <div class="numpad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
          <button type="button" key={k} onClick={() => press(k)}>
            {k}
          </button>
        ))}
        <button type="button" onClick={() => press('back')} aria-label="سڕینەوە">
          <Delete size={22} />
        </button>
        <button type="button" onClick={() => press('0')}>
          0
        </button>
        <button type="button" onClick={() => press('ok')} style={{ background: 'var(--blue)', color: '#fff', borderColor: 'var(--blue)', fontSize: 17 }}>
          باشە
        </button>
      </div>
      <div style={{ minHeight: 26, marginTop: 10, textAlign: 'center' }} class="danger-text">
        {error}
      </div>
    </div>
  );
}

export function Spinner({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ animation: 'spin 0.8s linear infinite' }}>
      <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="3" opacity="0.2" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
    </svg>
  );
}
