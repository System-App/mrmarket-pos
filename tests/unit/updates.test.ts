import { describe, expect, it, vi } from 'vitest';

vi.mock('virtual:pwa-register', () => ({ registerSW: () => async () => undefined }));

const { canUpdateNow, QUIET_LOCKED_MS, QUIET_SIGNED_IN_MS } = await import('../../src/services/updates');

const quiet = { setupDone: true, signedIn: false, cartLines: 0, dialogOpen: false, idleMs: QUIET_LOCKED_MS };

describe('automatic update moment', () => {
  it('updates on a quiet login or lock screen', () => {
    expect(canUpdateNow(quiet)).toBe(true);
    expect(canUpdateNow({ ...quiet, idleMs: QUIET_LOCKED_MS - 1 })).toBe(false);
  });

  it('never interrupts a sale, a window or the setup', () => {
    expect(canUpdateNow({ ...quiet, cartLines: 1, idleMs: 10 * QUIET_SIGNED_IN_MS })).toBe(false);
    expect(canUpdateNow({ ...quiet, dialogOpen: true, idleMs: 10 * QUIET_SIGNED_IN_MS })).toBe(false);
    expect(canUpdateNow({ ...quiet, setupDone: false, idleMs: 10 * QUIET_SIGNED_IN_MS })).toBe(false);
  });

  it('waits longer while someone is signed in', () => {
    expect(canUpdateNow({ ...quiet, signedIn: true })).toBe(false);
    expect(canUpdateNow({ ...quiet, signedIn: true, idleMs: QUIET_SIGNED_IN_MS })).toBe(true);
  });
});
