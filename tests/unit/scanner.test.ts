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
    // 50 ms between keys: too slow for the default setting.
    run(s, digitsKeys('6261001002002'), 50, 'Enter');
    expect(got).toEqual([]);

    const speed = speedForMeasured(50, 70);
    expect(speed).toEqual({ maxAvgGap: 80, resetGap: 115 });
    s.configure(optionsForSpeed(speed!));
    run(s, digitsKeys('6261001002002'), 50, 'Enter');
    expect(got).toEqual(['6261001002002']);

    // A quick "500" and Enter typed in a field is not a scan, even now.
    run(s, digitsKeys('500'), 40, 'Enter');
    expect(got).toEqual(['6261001002002']);
  });

  it('refuses to learn a scanner slower than typing', () => {
    expect(speedForMeasured(90, 120)).toBeNull();
    expect(optionsForSpeed({ maxAvgGap: 500, resetGap: 900 })).toMatchObject({ maxAvgGap: 120, resetGap: 250 });
    expect(optionsForSpeed({ maxAvgGap: 35, resetGap: 60 })).toMatchObject({ maxAvgGap: 35, resetGap: 60, minLength: 3, idleEnd: 90 });
  });
});
