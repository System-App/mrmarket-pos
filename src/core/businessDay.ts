import { addDays, dateFromYmd, minutesOfDay, parseHHMM, weekdayOf, ymdOf } from './dates';

export interface DayHours {
  open: string; // 'HH:MM'
  close: string; // 'HH:MM', may be after midnight (e.g. '01:00')
}

export interface Season {
  id: string;
  name: string;
  /** Yearly start, 'MM-DD'. The season lasts until the next season starts. */
  start: string;
  hours: DayHours;
  /** Optional hours for specific weekdays (0 = Sunday ... 6 = Saturday). */
  weekdays?: Partial<Record<number, DayHours>>;
}

export interface SpecialPeriod {
  id: string;
  name: string;
  from: string; // 'YYYY-MM-DD'
  to: string; // 'YYYY-MM-DD', inclusive
  hours: DayHours;
}

export interface WorkSchedule {
  seasons: Season[];
  specials: SpecialPeriod[];
}

export const DEFAULT_SCHEDULE: WorkSchedule = {
  seasons: [
    { id: 'summer', name: 'هاوین', start: '04-01', hours: { open: '08:00', close: '01:00' } },
    { id: 'winter', name: 'زستان', start: '11-01', hours: { open: '08:00', close: '23:00' } },
  ],
  specials: [],
};

export interface ResolvedHours extends DayHours {
  source: 'special' | 'season' | 'default';
  label: string;
}

/** Which opening hours apply on a calendar date. */
export function hoursFor(ymd: string, schedule: WorkSchedule): ResolvedHours {
  const special = schedule.specials.find((s) => s.from <= ymd && ymd <= s.to);
  if (special) return { ...special.hours, source: 'special', label: special.name };

  const seasons = [...schedule.seasons].sort((a, b) => a.start.localeCompare(b.start));
  if (seasons.length === 0) return { open: '08:00', close: '00:00', source: 'default', label: '' };

  const md = ymd.slice(5); // 'MM-DD'
  let season = seasons[seasons.length - 1]; // wraps from the previous year
  for (const s of seasons) if (s.start <= md) season = s;

  const weekday = weekdayOf(ymd);
  const hours = season.weekdays?.[weekday] ?? season.hours;
  return { ...hours, source: 'season', label: season.name };
}

/**
 * Minutes after midnight at which the business day changes on `ymd`.
 * It is the middle of the closed period between the previous day's closing
 * and this day's opening. Always between 00:00 and 12:00.
 */
export function dayBoundaryMinutes(ymd: string, schedule: WorkSchedule): number {
  const prev = hoursFor(addDays(ymd, -1), schedule);
  const today = hoursFor(ymd, schedule);
  const prevOpen = parseHHMM(prev.open);
  let close = parseHHMM(prev.close) % 1440;
  // A closing time at or before the opening time is after midnight.
  const closeAbs = close <= prevOpen ? close : close - 1440;
  const openAbs = parseHHMM(today.open) % 1440;
  if (openAbs - closeAbs <= 0) return 0;
  const mid = Math.floor((closeAbs + openAbs) / 2);
  return Math.min(Math.max(mid, 0), 720);
}

/** The business day a moment belongs to. */
export function businessDateOf(ts: number, schedule: WorkSchedule): string {
  const calendar = ymdOf(new Date(ts));
  const boundary = dayBoundaryMinutes(calendar, schedule);
  return minutesOfDay(ts) < boundary ? addDays(calendar, -1) : calendar;
}

/** Timestamp of the planned closing of a business day. */
export function closingTimeOf(businessYmd: string, schedule: WorkSchedule): number {
  const h = hoursFor(businessYmd, schedule);
  const open = parseHHMM(h.open);
  const close = parseHHMM(h.close) % 1440;
  const d = dateFromYmd(businessYmd);
  d.setHours(0, 0, 0, 0);
  const afterMidnight = close <= open;
  return d.getTime() + (afterMidnight ? 1440 + close : close) * 60_000;
}

/** Timestamp of the planned opening of a business day. */
export function openingTimeOf(businessYmd: string, schedule: WorkSchedule): number {
  const h = hoursFor(businessYmd, schedule);
  const d = dateFromYmd(businessYmd);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + parseHHMM(h.open) * 60_000;
}

export function validateSchedule(schedule: WorkSchedule): string[] {
  const errors: string[] = [];
  const starts = new Set<string>();
  for (const s of schedule.seasons) {
    if (!/^\d{2}-\d{2}$/.test(s.start)) errors.push(`بەرواری دەستپێکی «${s.name}» هەڵەیە`);
    if (starts.has(s.start)) errors.push(`دوو وەرز هەمان بەرواری دەستپێکیان هەیە`);
    starts.add(s.start);
    for (const h of [s.hours, ...Object.values(s.weekdays ?? {})]) {
      try {
        parseHHMM(h!.open);
        parseHHMM(h!.close);
      } catch {
        errors.push(`کاتی «${s.name}» هەڵەیە`);
      }
    }
  }
  for (const p of schedule.specials) {
    if (!(p.from <= p.to)) errors.push(`بەرواری «${p.name}» هەڵەیە`);
    try {
      parseHHMM(p.hours.open);
      parseHHMM(p.hours.close);
    } catch {
      errors.push(`کاتی «${p.name}» هەڵەیە`);
    }
  }
  if (schedule.seasons.length === 0) errors.push('لانیکەم یەک وەرز پێویستە');
  return errors;
}
