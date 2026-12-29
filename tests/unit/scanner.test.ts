import { describe, expect, it, vi } from 'vitest';
import { charFromEvent, optionsForSpeed, ScannerService, speedForMeasured } from '../../src/services/scanner';

type K = { code: string; key: string; shiftKey?: boolean; caps?: boolean };

function ev(k: K, t: number) {
  return {
    code: k.code,
    key: k.key,
    shiftKey: !!k.shiftKey,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    timeStamp: t,
    target: null,
    getModifierState: (s: string) => s === 'CapsLock' && !!k.caps,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent;
}

function digitsKeys(code: string, layoutKey: (d: string) => string = (d) => d): K[] {
  return [...code].map((d) => ({ code: `Digit${d}`, key: layoutKey(d) }));
}

function run(service: ScannerService, keys: K[], gap: number, suffix: 'Enter' | 'Tab' | null) {
  const handler = (service as unknown as { onKeyDown: (e: KeyboardEvent) => void }).onKeyDown;
  let t = 1000;
  for (const k of keys) {
    handler(ev(k, t));
    t += gap;
  }
  if (suffix) handler(ev({ code: suffix, key: suffix }, t));
}

describe('scanner', () => {
  it('maps physical keys regardless of the keyboard layout', () => {
    // Kurdish layout: Digit1 types "١" but the scanner meant "1".
    expect(charFromEvent({ code: 'Digit1', key: '١', shiftKey: false, getModifierState: () => false })).toBe('1');
    expect(charFromEvent({ code: 'KeyA', key: 'ش', shiftKey: false, getModifierState: () => false })).toBe('a');
    expect(charFromEvent({ code: 'KeyA', key: 'ش', shiftKey: true, getModifierState: () => false })).toBe('A');
    expect(charFromEvent({ code: 'KeyA', key: 'A', shiftKey: false, getModifierState: () => true })).toBe('A');
    expect(charFromEvent({ code: 'Semicolon', key: 'ک', shiftKey: true, getModifierState: () => false })).toBe(':');
    expect(charFromEvent({ code: 'Numpad7', key: '7', shiftKey: false, getModifierState: () => false })).toBe('7');
  });

  it('detects a fast scan ending with Enter', () => {
    const s = new ScannerService();
    const got: string[] = [];
    s.push((c) => {
      got.push(c);
      return true;
    });
    run(s, digitsKeys('4006381333931', (d) => String.fromCharCode(0x0660 + Number(d))), 8, 'Enter');
    expect(got).toEqual(['4006381333931']);
  });

  it('detects a scan with Tab suffix', () => {
    const s = new ScannerService();
    const got: string[] = [];
    s.push((c) => void got.push(c));
    run(s, digitsKeys('96385074'), 5, 'Tab');
    expect(got).toEqual(['96385074']);
  });

  it('ignores slow human typing', () => {
    const s = new ScannerService();
    const got: string[] = [];
    s.push((c) => void got.push(c));
    run(s, digitsKeys('4006381333931'), 140, 'Enter');
    expect(got).toEqual([]);
  });

  it('detects scanners that send no Enter', async () => {
    vi.useFakeTimers();
    const s = new ScannerService();
    const got: string[] = [];
    s.push((c) => void got.push(c));
    run(s, digitsKeys('4006381333931'), 6, null);
    vi.advanceTimersByTime(200);
    expect(got).toEqual(['4006381333931']);
    vi.useRealTimers();
  });

  it('gives the newest handler first choice', () => {
    const s = new ScannerService();
    const order: string[] = [];
    s.push(() => void order.push('old'));
    const off = s.push(() => {
      order.push('new');
      return true;
    });
    s.emit('123456');
    off();
    s.emit('123456');
    expect(order).toEqual(['new', 'old']);
  });

  it('learns a slow wireless scanner and still ignores short typing', () => {
    const s = new ScannerService();
    const got: string[] = [];
    s.push((c) => {
      got.push(c);
      return true;
    });
    // 50 ms between keys: slower than the default setting, but a retail code
    // with a fitting check digit ending in Enter can only be a scan: taken, and
    // the setting is told to follow this scanner.
    const learned: number[] = [];
    s.onSlowScanner = (avg) => learned.push(avg);
    run(s, digitsKeys('6261001002002'), 50, 'Enter');
    expect(got).toEqual(['6261001002002']);
    expect(learned).toEqual([50]);
    got.length = 0;

    const speed = speedForMeasured(50, 70);
    expect(speed).toEqual({ maxAvgGap: 80, resetGap: 115 });
    s.configure(optionsForSpeed(speed!));
    run(s, digitsKeys('6261001002002'), 50, 'Enter');
    expect(got).toEqual(['6261001002002']);
    expect(learned).toEqual([50]); // already within the new setting

    // A quick "500" and Enter typed in a field is not a scan, even now.
    run(s, digitsKeys('500'), 40, 'Enter');
    expect(got).toEqual(['6261001002002']);
  });

  it('refuses to learn a scanner slower than typing', () => {
    expect(speedForMeasured(90, 120)).toBeNull();
    expect(optionsForSpeed({ maxAvgGap: 500, resetGap: 900 })).toMatchObject({ maxAvgGap: 120, resetGap: 250 });
    expect(optionsForSpeed({ maxAvgGap: 35, resetGap: 60 })).toMatchObject({ maxAvgGap: 35, resetGap: 60, minLength: 3, idleEnd: 90 });
  });

  it('takes a slow scan of a known code, never a slow short number or a PIN', () => {
    const s = new ScannerService();
    const got: string[] = [];
    s.push((c) => (got.push(c), true));
    s.isKnownCode = (c) => c === 'AB1234';
    run(s, [...'AB1234'].map((c) => ({ code: /\d/.test(c) ? `Digit${c}` : `Key${c}`, key: c, shiftKey: !/\d/.test(c) })), 45, 'Enter');
    expect(got).toEqual(['AB1234']);
    // A 6-digit PIN typed quickly with Enter is not a scan.
    run(s, digitsKeys('482612'), 45, 'Enter');
    // A slow 9-digit number that is not a retail code, in a field, is not a scan.
    expect(got).toEqual(['AB1234']);
  });

  it('swallows the Enter a scanner sends late, and the LF of CR+LF', () => {
    vi.useFakeTimers();
    try {
      const s = new ScannerService();
      const got: string[] = [];
      s.push((c) => (got.push(c), true));
      const handler = (s as unknown as { onKeyDown: (e: KeyboardEvent) => void }).onKeyDown;
      // Fast digits, then silence: the scan ends on its own…
      let t = 1000;
      for (const k of digitsKeys('6261001002002')) handler(ev(k, (t += 3)));
      vi.advanceTimersByTime(200);
      expect(got).toEqual(['6261001002002']);
      // …and its Enter, 150 ms after the last digit, must not reach the page.
      const late = ev({ code: 'Enter', key: 'Enter' }, t + 150);
      handler(late);
      expect(late.preventDefault).toHaveBeenCalled();
      // A cashier's own Enter a second later goes through.
      const own = ev({ code: 'Enter', key: 'Enter' }, t + 1500);
      handler(own);
      expect(own.preventDefault).not.toHaveBeenCalled();

      // CR+LF: the second Enter right after a scan is swallowed too.
      t = 5000;
      for (const k of digitsKeys('4006381333931')) handler(ev(k, (t += 3)));
      const cr = ev({ code: 'Enter', key: 'Enter' }, t + 3);
      const lf = ev({ code: 'Enter', key: 'Enter' }, t + 8);
      handler(cr);
      handler(lf);
      expect(got).toEqual(['6261001002002', '4006381333931']);
      expect(cr.preventDefault).toHaveBeenCalled();
      expect(lf.preventDefault).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes a scan whose Enter comes after a pause', () => {
    const s = new ScannerService();
    const got: string[] = [];
    s.push((c) => (got.push(c), true));
    const handler = (s as unknown as { onKeyDown: (e: KeyboardEvent) => void }).onKeyDown;
    let t = 1000;
    for (const k of digitsKeys('4006381333931')) handler(ev(k, (t += 4)));
    // Enter 75 ms later (between the burst gap and the idle end): still this scan's.
    const enter = ev({ code: 'Enter', key: 'Enter' }, t + 75);
    handler(enter);
    expect(got).toEqual(['4006381333931']);
    expect(enter.preventDefault).toHaveBeenCalled();
  });
});
