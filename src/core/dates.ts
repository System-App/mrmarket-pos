// Local calendar helpers. Dates are 'YYYY-MM-DD' strings in the laptop's
// local time zone; timestamps are epoch milliseconds.

export function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

export function ymdOf(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Local noon of a 'YYYY-MM-DD' date (noon avoids any daylight-saving edge). */
export function dateFromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDays(ymd: string, days: number): string {
  const d = dateFromYmd(ymd);
  d.setDate(d.getDate() + days);
  return ymdOf(d);
}

export function weekdayOf(ymd: string): number {
  return dateFromYmd(ymd).getDay(); // 0 = Sunday
}

export function minutesOfDay(ts: number): number {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

/** 'HH:MM' -> minutes since midnight. '24:00' is accepted as 1440. */
export function parseHHMM(value: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) throw new Error(`invalid time: ${value}`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min !== 0)) throw new Error(`invalid time: ${value}`);
  return h * 60 + min;
}

export function formatHHMM(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

/** 20:30 -> "8:30 PM" */
export function formatTime12(ts: number): string {
  const d = new Date(ts);
  let h = d.getHours();
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${pad2(d.getMinutes())} ${suffix}`;
}

export function formatMinutes12(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  let h = Math.floor(m / 60);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${pad2(m % 60)} ${suffix}`;
}

/** '2026-12-06' -> '06/12/2026' */
export function formatDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateTime(ts: number): string {
  return `${formatDate(ymdOf(new Date(ts)))} ${formatTime12(ts)}`;
}

export function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((dateFromYmd(toYmd).getTime() - dateFromYmd(fromYmd).getTime()) / 86_400_000);
}

export const WEEKDAY_NAMES = ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'];
