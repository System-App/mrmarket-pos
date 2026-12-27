/**
 * The Windows touch keyboard comes up whenever a text field gets the focus
 * after any tap, also when the system itself moves the focus: back to the
 * scan field after a sale, into the first field of a dialog. On the shop's
 * touchscreen that covers half the screen and the cashier has to close it
 * again and again.
 *
 * Here the keyboard comes up only when a person taps a text field. Every
 * other focus gives the field inputmode="none", which Chrome and Edge on
 * Windows honour by keeping the touch keyboard closed. Typing on a real
 * keyboard and scanning are not affected: inputmode only concerns the
 * on-screen keyboard.
 */

/** data-kb-own: the field's own inputmode while it is set to "none" ('' = it had none). */
const OWN = 'kbOwn';
/** A focus this soon after a tap on the same field comes from that tap. */
const TAP_MS = 1500;

const NOT_TEXT = new Set([
  'button',
  'checkbox',
  'color',
  'date',
  'datetime-local',
  'file',
  'hidden',
  'image',
  'month',
  'radio',
  'range',
  'reset',
  'submit',
  'time',
  'week',
]);

type TextField = HTMLInputElement | HTMLTextAreaElement;

export function isTextField(el: unknown): el is TextField {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !NOT_TEXT.has(el.type);
}

/** Keeps the touch keyboard closed for this field, remembering its own inputmode. */
export function keepClosed(el: TextField): void {
  const own = el.getAttribute('inputmode');
  // Already closed: by this rule, or by the field itself (then there is nothing to give back).
  if (own === 'none') return;
  el.dataset[OWN] = own ?? '';
  el.setAttribute('inputmode', 'none');
}

/** Gives the field its own inputmode back, so the touch keyboard can come up. */
export function allowKeyboard(el: TextField): void {
  const own = el.dataset[OWN];
  if (own === undefined) return;
  delete el.dataset[OWN];
  if (own) el.setAttribute('inputmode', own);
  else el.removeAttribute('inputmode');
}

/** The text field a tap means: the field itself, or the field of a tapped label. */
function fieldOf(target: EventTarget | null): TextField | null {
  if (!(target instanceof Element)) return null;
  const direct = target.closest('input, textarea');
  if (direct) return isTextField(direct) ? direct : null;
  // A button inside a field's label (clear, show password) is not a tap on the field.
  if (target.closest('button, select, a')) return null;
  const control = target.closest('label')?.control ?? null;
  return isTextField(control) ? control : null;
}

let tapped: { el: TextField; at: number } | null = null;

function onPointerDown(e: PointerEvent): void {
  // A mouse or a real keyboard never brings up the touch keyboard.
  if (e.pointerType === 'mouse') return;
  const el = fieldOf(e.target);
  if (!el) return;
  tapped = { el, at: performance.now() };
  allowKeyboard(el);
}

function onFocusIn(e: FocusEvent): void {
  const el = e.target;
  if (!isTextField(el)) return;
  if (tapped && tapped.el === el && performance.now() - tapped.at < TAP_MS) return;
  keepClosed(el);
}

function onFocusOut(e: FocusEvent): void {
  const el = e.target;
  if (isTextField(el)) keepClosed(el);
}

let installed = false;

/** Turns the rule on for the whole laptop app. */
export function installTouchKeyboardPolicy(): void {
  if (installed) return;
  installed = true;
  // Capture phase, so this runs before any screen's own handlers move the focus.
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);
}
