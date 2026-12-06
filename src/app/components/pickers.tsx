// Date and time pickers that always show the formats the market agreed on
// (dd/mm/yyyy and 12-hour AM/PM), whatever language Windows is set to.
// Native <input type=date|time> follows the Windows locale, so it is not used.
import { useState } from 'preact/hooks';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-preact';
import { addDays, dateFromYmd, formatDate, formatHHMM, pad2, parseHHMM, WEEKDAY_NAMES, weekdayOf, ymdOf } from '../../core/dates';
import { Dialog, Num } from './ui';

export const MONTH_NAMES = [
  'کانوونی دووەم',
  'شوبات',
  'ئازار',
  'نیسان',
  'ئایار',
  'حوزەیران',
  'تەممووز',
  'ئاب',
  'ئەیلوول',
  'تشرینی یەکەم',
  'تشرینی دووەم',
  'کانوونی یەکەم',
];

/** Short weekday headers, week starting on Saturday. */
const WEEK_HEAD = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ھ'];

function daysInMonth(year: number, month1: number): number {
  return new Date(year, month1, 0).getDate();
}

// ---------- Time ----------

/** 'HH:MM' (24h) value, shown as hour / minute / AM-PM. */
export function TimeInput({ value, onChange, step = 5, disabled }: { value: string; onChange: (v: string) => void; step?: number; disabled?: boolean }) {
  let minutes = 0;
  try {
    minutes = parseHHMM(value) % 1440;
  } catch {
    minutes = 0;
  }
  const h24 = Math.floor(minutes / 60);
  const min = minutes % 60;
  const pm = h24 >= 12;
  const h12 = h24 % 12 || 12;

  const minuteOptions: number[] = [];
  for (let m = 0; m < 60; m += step) minuteOptions.push(m);
  if (!minuteOptions.includes(min)) minuteOptions.push(min), minuteOptions.sort((a, b) => a - b);

  function emit(nextH12: number, nextMin: number, nextPm: boolean) {
    const h = (nextH12 % 12) + (nextPm ? 12 : 0);
    onChange(formatHHMM(h * 60 + nextMin));
  }

  return (
    <div class="time-input" dir="ltr">
      <select class="select" value={h12} disabled={disabled} aria-label="کاتژمێر" onChange={(e) => emit(Number((e.target as HTMLSelectElement).value), min, pm)}>
        {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span class="time-sep">:</span>
      <select class="select" value={min} disabled={disabled} aria-label="خولەک" onChange={(e) => emit(h12, Number((e.target as HTMLSelectElement).value), pm)}>
        {minuteOptions.map((m) => (
          <option key={m} value={m}>
            {pad2(m)}
          </option>
        ))}
      </select>
      <div class="ampm">
        <button type="button" class={!pm ? 'active' : ''} disabled={disabled} onClick={() => emit(h12, min, false)}>
          AM
        </button>
        <button type="button" class={pm ? 'active' : ''} disabled={disabled} onClick={() => emit(h12, min, true)}>
          PM
        </button>
      </div>
    </div>
  );
}

// ---------- Month + day (yearly dates such as season starts) ----------

/** 'MM-DD' value. */
export function MonthDayInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [mm, dd] = /^\d{2}-\d{2}$/.test(value) ? value.split('-').map(Number) : [1, 1];
  const maxDay = daysInMonth(2024, mm); // leap year, so 29 Feb is allowed
  function emit(m: number, d: number) {
    onChange(`${pad2(m)}-${pad2(Math.min(d, daysInMonth(2024, m)))}`);
  }
  return (
    <div class="md-input">
      <select class="select" value={dd} aria-label="ڕۆژ" onChange={(e) => emit(mm, Number((e.target as HTMLSelectElement).value))}>
        {Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </select>
      <select class="select" value={mm} aria-label="مانگ" onChange={(e) => emit(Number((e.target as HTMLSelectElement).value), dd)}>
        {MONTH_NAMES.map((name, i) => (
          <option key={i} value={i + 1}>
            {name} ({i + 1})
          </option>
        ))}
      </select>
    </div>
  );
}

// ---------- Full date ----------

/** 'YYYY-MM-DD' value ('' = empty). Opens a touch-friendly calendar. */
export function DateInput({
  value,
  onChange,
  min,
  max,
  allowClear,
  placeholder = 'هەڵبژاردنی بەروار',
  title = 'هەڵبژاردنی بەروار',
}: {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  allowClear?: boolean;
  placeholder?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div class="date-input">
        <button type="button" class="input date-btn" onClick={() => setOpen(true)}>
          <CalendarDays size={18} />
          <span class={value ? 'num' : 'muted'}>{value ? formatDate(value) : placeholder}</span>
        </button>
        {allowClear && value && (
          <button type="button" class="btn ghost icon sm" aria-label="سڕینەوە" onClick={() => onChange('')}>
            <X size={18} />
          </button>
        )}
      </div>
      {open && (
        <CalendarDialog
          title={title}
          value={value}
          min={min}
          max={max}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** A business date with previous / next day buttons. */
export function DayNav({ value, onChange, max }: { value: string; onChange: (v: string) => void; max?: string }) {
  const [open, setOpen] = useState(false);
  const next = addDays(value, 1);
  return (
    <div class="day-nav">
      <button type="button" class="btn soft icon" aria-label="ڕۆژی پێشوو" onClick={() => onChange(addDays(value, -1))}>
        <ChevronRight size={20} />
      </button>
      <button type="button" class="btn soft day-nav-date" onClick={() => setOpen(true)}>
        <CalendarDays size={18} />
        <span>
          {WEEKDAY_NAMES[weekdayOf(value)]} <Num>{formatDate(value)}</Num>
        </span>
      </button>
      <button type="button" class="btn soft icon" aria-label="ڕۆژی داهاتوو" disabled={max !== undefined && next > max} onClick={() => onChange(next)}>
        <ChevronLeft size={20} />
      </button>
      {max !== undefined && value !== max && (
        <button type="button" class="btn ghost sm" onClick={() => onChange(max)}>
          ئەمڕۆ
        </button>
      )}
      {open && (
        <CalendarDialog
          title="هەڵبژاردنی ڕۆژ"
          value={value}
          max={max}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

export function CalendarDialog({ title, value, min, max, onPick, onClose }: { title: string; value: string; min?: string; max?: string; onPick: (v: string) => void; onClose: () => void }) {
  const today = ymdOf(new Date());
  const start = dateFromYmd(value || today);
  const [year, setYear] = useState(start.getFullYear());
  const [month, setMonth] = useState(start.getMonth() + 1); // 1..12

  function shift(delta: number) {
    let m = month + delta;
    let y = year;
    if (m < 1) (m = 12), (y -= 1);
    if (m > 12) (m = 1), (y += 1);
    setMonth(m);
    setYear(y);
  }

  const first = `${year}-${pad2(month)}-01`;
  // Saturday-first offset: JS getDay() 6 (Saturday) -> 0.
  const offset = (dateFromYmd(first).getDay() + 1) % 7;
  const total = daysInMonth(year, month);
  const cells: (string | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= total; d++) cells.push(`${year}-${pad2(month)}-${pad2(d)}`);
  while (cells.length % 7) cells.push(null);

  const years: number[] = [];
  const nowY = new Date().getFullYear();
  for (let y = Math.min(nowY - 5, year); y <= Math.max(nowY + 6, year); y++) years.push(y);

  const disabled = (d: string) => (min !== undefined && d < min) || (max !== undefined && d > max);

  return (
    <Dialog title={title} onClose={onClose} size="narrow" closeOnBackdrop>
      <div class="cal">
        <div class="cal-head">
          <button type="button" class="btn ghost icon" aria-label="مانگی پێشوو" onClick={() => shift(-1)}>
            <ChevronRight size={22} />
          </button>
          <select class="select" value={month} aria-label="مانگ" onChange={(e) => setMonth(Number((e.target as HTMLSelectElement).value))}>
            {MONTH_NAMES.map((n, i) => (
              <option key={i} value={i + 1}>
                {n}
              </option>
            ))}
          </select>
          <select class="select" value={year} aria-label="ساڵ" onChange={(e) => setYear(Number((e.target as HTMLSelectElement).value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <button type="button" class="btn ghost icon" aria-label="مانگی داهاتوو" onClick={() => shift(1)}>
            <ChevronLeft size={22} />
          </button>
        </div>
        <div class="cal-grid">
          {WEEK_HEAD.map((w) => (
            <div key={w} class="cal-wd">
              {w}
            </div>
          ))}
          {cells.map((d, i) =>
            d === null ? (
              <div key={'e' + i} />
            ) : (
              <button
                type="button"
                key={d}
                class={`cal-day${d === value ? ' sel' : ''}${d === today ? ' today' : ''}`}
                disabled={disabled(d)}
                onClick={() => onPick(d)}
              >
                {Number(d.slice(8))}
              </button>
            ),
          )}
        </div>
        <div class="cal-foot">
          <button type="button" class="btn soft sm" disabled={disabled(today)} onClick={() => onPick(today)}>
            ئەمڕۆ
          </button>
          <button type="button" class="btn soft sm" disabled={disabled(addDays(today, -1))} onClick={() => onPick(addDays(today, -1))}>
            دوێنێ
          </button>
          <div class="grow" />
          <span class="muted num">{value ? formatDate(value) : ''}</span>
        </div>
      </div>
    </Dialog>
  );
}
