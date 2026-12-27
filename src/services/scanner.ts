// Detects barcode scanners that act as a keyboard (USB "HID" or wireless).
//
// A scanner "types" a whole code within a few milliseconds per key; a person
// types far slower. Characters are read from the physical key (event.code),
// so the result is the same whatever language the Windows keyboard is set to.

import { cleanBarcode } from '../core/barcode';
import { toLatinDigits } from '../core/text';

export type ScanHandler = (code: string) => boolean | void;

const US_SHIFTED: Record<string, [string, string]> = {
  Backquote: ['`', '~'],
  Minus: ['-', '_'],
  Equal: ['=', '+'],
  BracketLeft: ['[', '{'],
  BracketRight: [']', '}'],
  Backslash: ['\\', '|'],
  Semicolon: [';', ':'],
  Quote: ["'", '"'],
  Comma: [',', '<'],
  Period: ['.', '>'],
  Slash: ['/', '?'],
  Space: [' ', ' '],
};
const DIGIT_SHIFTED = [')', '!', '@', '#', '$', '%', '^', '&', '*', '('];
const NUMPAD: Record<string, string> = {
  NumpadDecimal: '.',
  NumpadDivide: '/',
  NumpadMultiply: '*',
  NumpadSubtract: '-',
  NumpadAdd: '+',
};

/** Character a key produces on a US keyboard, independent of the active layout. */
export function charFromEvent(e: Pick<KeyboardEvent, 'code' | 'key' | 'shiftKey' | 'getModifierState'>): string | null {
  const code = e.code;
  const caps = typeof e.getModifierState === 'function' && e.getModifierState('CapsLock');
  if (/^Key[A-Z]$/.test(code)) {
    const upper = e.shiftKey !== caps;
    const ch = code.slice(3);
    return upper ? ch : ch.toLowerCase();
  }
  if (/^Digit\d$/.test(code)) {
    const d = Number(code.slice(5));
    return e.shiftKey ? DIGIT_SHIFTED[d] : String(d);
  }
  if (/^Numpad\d$/.test(code)) return code.slice(6);
  if (NUMPAD[code]) return NUMPAD[code];
  if (US_SHIFTED[code]) return US_SHIFTED[code][e.shiftKey ? 1 : 0];
  // Some scanners send keys without a physical code; fall back to the key value.
  if (e.key && e.key.length === 1) return toLatinDigits(e.key);
  return null;
}

export interface ScannerOptions {
  /** Max average milliseconds between keys for a burst to count as a scan. */
  maxAvgGap: number;
  /** A gap larger than this starts a new burst. */
  resetGap: number;
  /** Minimum length of a scan that ends with Enter/Tab. */
  minLength: number;
  /** Minimum length of a scan without a terminating key. */
  minLengthNoSuffix: number;
  /** Silence after the last key that ends a scan without Enter/Tab. */
  idleEnd: number;
}

export const DEFAULT_SCANNER_OPTIONS: ScannerOptions = {
  maxAvgGap: 35,
  resetGap: 60,
  minLength: 3,
  minLengthNoSuffix: 6,
  idleEnd: 90,
};

/** The speed a scanner was set to in the settings (milliseconds between keys). */
export interface ScannerSpeed {
  maxAvgGap: number;
  resetGap: number;
}

/** The slowest scanner accepted: anything slower could be a fast typist. */
export const SLOWEST_SCANNER_GAP = 120;

/**
 * Options for a scanner of the given speed. A slow scanner also needs at least
 * 6 characters before Enter, so a person typing a short number and Enter in a
 * field is never taken for a scan (every real code here has 8 or more).
 */
export function optionsForSpeed(speed: ScannerSpeed): ScannerOptions {
  const maxAvgGap = Math.min(SLOWEST_SCANNER_GAP, Math.max(DEFAULT_SCANNER_OPTIONS.maxAvgGap, speed.maxAvgGap));
  const resetGap = Math.min(250, Math.max(DEFAULT_SCANNER_OPTIONS.resetGap, speed.resetGap));
  const slow = maxAvgGap > DEFAULT_SCANNER_OPTIONS.maxAvgGap;
  return {
    maxAvgGap,
    resetGap,
    minLength: slow ? 6 : DEFAULT_SCANNER_OPTIONS.minLength,
    minLengthNoSuffix: DEFAULT_SCANNER_OPTIONS.minLengthNoSuffix,
    idleEnd: Math.max(DEFAULT_SCANNER_OPTIONS.idleEnd, resetGap + 30),
  };
}

/**
 * The speed to set for a scanner measured on the scanner test screen, or null
 * when it is too slow to tell apart from typing.
 */
export function speedForMeasured(avgGap: number, maxGap: number): ScannerSpeed | null {
  const maxAvgGap = Math.max(DEFAULT_SCANNER_OPTIONS.maxAvgGap, Math.ceil(avgGap * 1.5 + 5));
  if (maxAvgGap > SLOWEST_SCANNER_GAP) return null;
  return { maxAvgGap, resetGap: Math.min(250, Math.max(DEFAULT_SCANNER_OPTIONS.resetGap, Math.ceil(maxGap * 1.5 + 10))) };
}

interface Burst {
  chars: string[];
  times: number[];
  target: HTMLInputElement | HTMLTextAreaElement | null;
  valueBefore: string;
  selStart: number | null;
  /**
   * Keys kept out of the focused field because they came at scanner speed
   * (the real characters the keyboard layout produced). Typed into the field
   * after all if the burst turns out to be a person typing.
   */
  held: string[];
  /** Once a key is held, the rest of the burst is held too, so nothing changes order. */
  holding: boolean;
}

/** Puts held-back characters into a field at the caret, as if typed. */
function typeInto(t: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  try {
    const start = t.selectionStart ?? t.value.length;
    const end = t.selectionEnd ?? start;
    t.setRangeText(text, start, end, 'end');
  } catch {
    // Some input types (number) have no selection: add to the end.
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(t), 'value')?.set;
    setter?.call(t, t.value + text);
  }
  t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
}

function editable(el: EventTarget | null): HTMLInputElement | HTMLTextAreaElement | null {
  if (!el || typeof HTMLInputElement === 'undefined') return null;
  if (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(el.type)) return el;
  if (el instanceof HTMLTextAreaElement) return el;
  return null;
}

export class ScannerService {
  private handlers: ScanHandler[] = [];
  private burst: Burst | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** When the last key was handled (page clock), to tell a quiet scanner from a busy page. */
  private lastHandledAt = 0;
  private idleWaits = 0;
  private opts: ScannerOptions;
  private attached = false;
  /** Last scans, newest first, for the scanner test screen. */
  public history: { code: string; at: number; avgGap: number; suffix: string }[] = [];
  public onAnyScan: ((info: { code: string; avgGap: number; suffix: string }) => void) | null = null;

  constructor(opts: Partial<ScannerOptions> = {}) {
    this.opts = { ...DEFAULT_SCANNER_OPTIONS, ...opts };
  }

  /** Applies the scanner speed from the settings. */
  configure(opts: ScannerOptions): void {
    this.opts = { ...opts };
  }

  get options(): ScannerOptions {
    return { ...this.opts };
  }

  attach(target: Window = window): void {
    if (this.attached) return;
    this.attached = true;
    target.addEventListener('keydown', this.onKeyDown, true);
  }

  detach(target: Window = window): void {
    target.removeEventListener('keydown', this.onKeyDown, true);
    this.attached = false;
  }

  /** The newest handler gets scans first; returning true stops older ones. */
  push(handler: ScanHandler): () => void {
    this.handlers.push(handler);
    return () => {
      this.handlers = this.handlers.filter((h) => h !== handler);
    };
  }

  /** Lets tests and the camera scanner feed a code as if it was scanned. */
  emit(raw: string, avgGap = 0, suffix = 'manual'): void {
    const code = cleanBarcode(raw);
    if (!code) return;
    this.history.unshift({ code, at: Date.now(), avgGap, suffix });
    this.history = this.history.slice(0, 20);
    this.onAnyScan?.({ code, avgGap, suffix });
    for (let i = this.handlers.length - 1; i >= 0; i--) {
      if (this.handlers[i](code) === true) return;
    }
  }

  private avgGap(b: Burst): number {
    if (b.times.length < 2) return Infinity;
    return (b.times[b.times.length - 1] - b.times[0]) / (b.times.length - 1);
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private restoreTarget(b: Burst): void {
    let t = b.target;
    if (!t) {
      // Nothing was focused when the scan began, but a screen may have moved the
      // focus into a field during the burst (the sale screen does). The scanned
      // characters were then appended to that field: take them off its end.
      const active = editable(typeof document === 'undefined' ? null : document.activeElement);
      if (!active || !active.isConnected) return;
      const n = b.chars.length - b.held.length;
      if (active.value.length >= n) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(active), 'value')?.set;
        setter?.call(active, active.value.slice(0, active.value.length - n));
        active.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }
    if (!t.isConnected) return;
    // Remove the characters the scanner typed into the focused field (only the
    // first ones: keys at scanner speed were held back and never reached it).
    if (t.value !== b.valueBefore) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(t), 'value')?.set;
      setter?.call(t, b.valueBefore);
      t.dispatchEvent(new Event('input', { bubbles: true }));
      if (b.selStart !== null) {
        try {
          t.setSelectionRange(b.selStart, b.selStart);
        } catch {
          /* some input types do not support selection */
        }
      }
    }
  }

  private finish(suffix: string): boolean {
    const b = this.burst;
    this.burst = null;
    this.clearIdle();
    if (!b) return false;
    const code = b.chars.join('');
    const gap = this.avgGap(b);
    const minLen = suffix === 'none' ? this.opts.minLengthNoSuffix : this.opts.minLength;
    if (code.length < minLen || gap > this.opts.maxAvgGap) {
      // A person typing fast: the held-back keys go into the field after all.
      if (b.held.length && b.target?.isConnected) typeInto(b.target, b.held.join(''));
      return false;
    }
    this.restoreTarget(b);
    this.emit(code, Math.round(gap * 10) / 10, suffix);
    return true;
  }

  /**
   * The scanner went quiet without Enter. If the page was busy (this timer ran
   * late), keys may still be waiting in the queue: let them in first, so a slow
   * moment never cuts a scan in two.
   */
  private onIdle = (): void => {
    const late = performance.now() - this.lastHandledAt - this.opts.idleEnd;
    const pending = (navigator as Navigator & { scheduling?: { isInputPending?: () => boolean } }).scheduling?.isInputPending?.() ?? false;
    if ((late > 40 || pending) && this.idleWaits < 5) {
      this.idleWaits++;
      this.idleTimer = setTimeout(this.onIdle, 15);
      return;
    }
    this.finish('none');
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    const now = e.timeStamp || performance.now();

    if (e.key === 'Enter' || e.key === 'Tab' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Tab') {
      if (this.burst && now - this.burst.times[this.burst.times.length - 1] <= this.opts.resetGap) {
        if (this.finish(e.key === 'Tab' ? 'tab' : 'enter')) {
          e.preventDefault();
          e.stopPropagation();
        }
      } else {
        this.burst = null;
      }
      return;
    }

    const ch = charFromEvent(e);
    if (ch === null) return;

    const b = this.burst;
    if (!b || now - b.times[b.times.length - 1] > this.opts.resetGap) {
      // A new burst: the last one is settled first (a scan without Enter, or
      // typing whose held-back keys go in before this one).
      if (b) this.finish('none');
      const target = editable(e.target);
      this.burst = {
        chars: [ch],
        times: [now],
        target,
        valueBefore: target?.value ?? '',
        selStart: target?.selectionStart ?? null,
        held: [],
        holding: false,
      };
    } else {
      // A key at scanner speed into a field is held back: a scan then never
      // types into the field, so the screen is not redrawn for every digit
      // (that is what made long scanning sessions slow down and stall).
      const fast = now - b.times[b.times.length - 1] <= this.opts.maxAvgGap;
      if (b.target && (b.holding || fast) && e.key.length === 1) {
        e.preventDefault();
        b.held.push(e.key);
        b.holding = true;
      }
      b.chars.push(ch);
      b.times.push(now);
    }
    this.lastHandledAt = performance.now();
    this.idleWaits = 0;
    this.clearIdle();
    this.idleTimer = setTimeout(this.onIdle, this.opts.idleEnd);
  };
}

export const scanner = new ScannerService();
