import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/app/state', () => ({ settings: { value: { backup: { keepDaily: 30, keepMonthly: 12 }, schedule: { seasons: [], specials: [] } } } }));
vi.mock('../../src/services/sound', () => ({ sounds: { warn: () => {} } }));

const { filesToPrune } = await import('../../src/services/backupService');

describe('backup retention', () => {
  it('keeps the newest days and one per month, and never touches other files', () => {
    const names: string[] = ['MRMarket-latest.mrbackup', 'notes.txt', 'MRMarket-2026-01-01.mrbackup.old'];
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 28; d += 3) names.push(`MRMarket-2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}.mrbackup`);
    }
    const gone = filesToPrune(names, 5, 3);
    expect(gone).not.toContain('MRMarket-latest.mrbackup');
    expect(gone).not.toContain('notes.txt');
    expect(gone).not.toContain('MRMarket-2026-01-01.mrbackup.old');
    expect(gone).not.toContain('MRMarket-2026-12-28.mrbackup'); // newest
    expect(gone).not.toContain('MRMarket-2026-11-28.mrbackup'); // last of November kept as monthly
    expect(gone).toContain('MRMarket-2026-11-01.mrbackup');
    expect(gone).toContain('MRMarket-2026-01-28.mrbackup'); // too old for monthly
    const kept = names.filter((n) => n.startsWith('MRMarket-2026-') && n.endsWith('.mrbackup') && !gone.includes(n));
    expect(kept.length).toBe(5 + 2); // 5 newest (all in December) + Nov and Oct monthly
  });
});
