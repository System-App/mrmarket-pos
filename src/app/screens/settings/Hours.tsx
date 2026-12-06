import { CalendarClock, CalendarPlus, Clock, Plus, Trash2 } from 'lucide-preact';
import { dayBoundaryMinutes, hoursFor, validateSchedule, type DayHours, type Season, type SpecialPeriod, type WorkSchedule } from '../../../core/businessDay';
import { addDays, formatDate, formatMinutes12, parseHHMM, WEEKDAY_NAMES } from '../../../core/dates';
import { newId } from '../../../db/db';
import { businessDate } from '../../state';
import { DateInput, MonthDayInput, TimeInput } from '../../components/pickers';
import { Field, Num, Switch } from '../../components/ui';
import { Section, SaveBar, useSettingsDraft } from './common';

// Saturday first, like the Kurdish week.
const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];

function hoursText(h: DayHours): string {
  return `${formatMinutes12(parseHHMM(h.open))} – ${formatMinutes12(parseHHMM(h.close))}`;
}

export function HoursSettings() {
  const { draft, setDraft, dirty, busy, save, reset } = useSettingsDraft(
    (s) => s.schedule,
    (s, schedule) => ({ ...s, schedule }),
    'کاتی کار',
  );
  const today = businessDate.value;

  function setSeason(i: number, next: Season) {
    const seasons = draft.seasons.map((s, j) => (j === i ? next : s));
    setDraft({ ...draft, seasons });
  }
  function setSpecial(i: number, next: SpecialPeriod) {
    setDraft({ ...draft, specials: draft.specials.map((s, j) => (j === i ? next : s)) });
  }
  function addSpecial(name: string, days: number) {
    const from = today;
    setDraft({ ...draft, specials: [...draft.specials, { id: newId(), name, from, to: addDays(from, days - 1), hours: { open: '08:00', close: '00:00' } }] });
  }

  // Preview of the next 7 days with the edited schedule.
  const preview = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => ({ d, h: hoursFor(d, draft) }));
  const boundary = dayBoundaryMinutes(addDays(today, 1), draft);

  return (
    <>
      <Section
        title="وەرزەکان"
        hint="هەر وەرزێک لە ڕێکەوتی خۆیەوە دەست پێ دەکات تا وەرزی دواتر. دەتوانیت بۆ هەندێک ڕۆژی هەفتە کاتی جیاواز دابنێیت (بۆ نموونە هەینی)."
        icon={<Clock size={22} color="var(--orange)" />}
      >
        {draft.seasons.map((season, i) => (
          <div key={season.id} class="card card-pad" style={{ background: 'var(--surface-2)', padding: 16 }}>
            <div class="row" style={{ marginBottom: 10 }}>
              <input class="input" style={{ maxWidth: 220, fontWeight: 700 }} value={season.name} onInput={(e) => setSeason(i, { ...season, name: (e.target as HTMLInputElement).value })} />
              <div class="grow" />
              {draft.seasons.length > 1 && (
                <button class="btn ghost icon sm" title="سڕینەوە" onClick={() => setDraft({ ...draft, seasons: draft.seasons.filter((_, j) => j !== i) })}>
                  <Trash2 size={18} />
                </button>
              )}
            </div>
            <div class="season-grid">
              <Field label="لە ڕێکەوتی">
                <MonthDayInput value={season.start} onChange={(v) => setSeason(i, { ...season, start: v })} />
              </Field>
              <Field label="کردنەوە">
                <TimeInput value={season.hours.open} onChange={(v) => setSeason(i, { ...season, hours: { ...season.hours, open: v } })} />
              </Field>
              <Field label="داخستن">
                <TimeInput value={season.hours.close} onChange={(v) => setSeason(i, { ...season, hours: { ...season.hours, close: v } })} />
              </Field>
            </div>
            <details style={{ marginTop: 12 }}>
              <summary class="label" style={{ cursor: 'pointer' }}>
                ڕۆژی تایبەت لە هەفتەدا {Object.keys(season.weekdays ?? {}).length > 0 && <span class="badge blue">{Object.keys(season.weekdays ?? {}).length}</span>}
              </summary>
              <div class="col" style={{ gap: 8, marginTop: 10 }}>
                {WEEK_ORDER.map((wd) => {
                  const own = season.weekdays?.[wd];
                  return (
                    <div key={wd} class="row wrap" style={{ gap: 12 }}>
                      <Switch
                        on={!!own}
                        onChange={(on) => {
                          const weekdays = { ...(season.weekdays ?? {}) };
                          if (on) weekdays[wd] = { ...season.hours };
                          else delete weekdays[wd];
                          setSeason(i, { ...season, weekdays });
                        }}
                        label={WEEKDAY_NAMES[wd]}
                      />
                      <b style={{ width: 90 }}>{WEEKDAY_NAMES[wd]}</b>
                      {own ? (
                        <>
                          <TimeInput value={own.open} onChange={(v) => setSeason(i, { ...season, weekdays: { ...season.weekdays, [wd]: { ...own, open: v } } })} />
                          <span class="muted">بۆ</span>
                          <TimeInput value={own.close} onChange={(v) => setSeason(i, { ...season, weekdays: { ...season.weekdays, [wd]: { ...own, close: v } } })} />
                        </>
                      ) : (
                        <span class="faint">وەک ڕۆژانی تر</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </details>
          </div>
        ))}
        <div>
          <button
            class="btn soft"
            onClick={() => setDraft({ ...draft, seasons: [...draft.seasons, { id: newId(), name: 'وەرزی نوێ', start: '06-01', hours: { open: '08:00', close: '00:00' } }] })}
          >
            <Plus size={18} /> وەرزی نوێ
          </button>
        </div>
      </Section>

      <Section title="ماوەی تایبەت" hint="ڕەمەزان، جەژن یان هەر ماوەیەک کە کاتی کار جیاوازە. لە سەرووی وەرزەکانەوەیە." icon={<CalendarClock size={22} color="var(--blue)" />}>
        {draft.specials.length === 0 && <div class="muted">هیچ ماوەیەکی تایبەت نییە.</div>}
        {draft.specials.map((p, i) => (
          <div key={p.id} class="card card-pad" style={{ background: 'var(--surface-2)', padding: 16 }}>
            <div class="row" style={{ marginBottom: 10 }}>
              <input class="input" style={{ maxWidth: 220, fontWeight: 700 }} value={p.name} onInput={(e) => setSpecial(i, { ...p, name: (e.target as HTMLInputElement).value })} />
              <div class="grow" />
              <button class="btn ghost icon sm" title="سڕینەوە" onClick={() => setDraft({ ...draft, specials: draft.specials.filter((_, j) => j !== i) })}>
                <Trash2 size={18} />
              </button>
            </div>
            <div class="grid-2">
              <Field label="لە">
                <DateInput value={p.from} onChange={(v) => v && setSpecial(i, { ...p, from: v, to: p.to < v ? v : p.to })} />
              </Field>
              <Field label="بۆ (ئەم ڕۆژەش لەخۆ دەگرێت)">
                <DateInput value={p.to} min={p.from} onChange={(v) => v && setSpecial(i, { ...p, to: v })} />
              </Field>
              <Field label="کردنەوە">
                <TimeInput value={p.hours.open} onChange={(v) => setSpecial(i, { ...p, hours: { ...p.hours, open: v } })} />
              </Field>
              <Field label="داخستن">
                <TimeInput value={p.hours.close} onChange={(v) => setSpecial(i, { ...p, hours: { ...p.hours, close: v } })} />
              </Field>
            </div>
          </div>
        ))}
        <div class="row wrap">
          <button class="btn soft" onClick={() => addSpecial('ڕەمەزان', 30)}>
            <CalendarPlus size={18} /> ڕەمەزان
          </button>
          <button class="btn soft" onClick={() => addSpecial('جەژن', 4)}>
            <CalendarPlus size={18} /> جەژن
          </button>
          <button class="btn soft" onClick={() => addSpecial('ماوەی تایبەت', 1)}>
            <Plus size={18} /> هی تر
          </button>
        </div>
      </Section>

      <Section title="پێشبینینی 7 ڕۆژی داهاتوو" hint={<>ڕۆژی کار لە نێوەی کاتی داخراوبوون دەگۆڕێت (بۆ سبەی: <Num>{formatMinutes12(boundary)}</Num>)، نەک لە نیوەشەو؛ بۆیە فرۆشتنی دوای نیوەشەو هی هەمان ڕۆژی کارە.</>}>
        <table class="table">
          <tbody>
            {preview.map(({ d, h }) => (
              <tr key={d}>
                <td style={{ width: 130 }}>
                  <b>{WEEKDAY_NAMES[new Date(d + 'T12:00').getDay()]}</b>
                </td>
                <td style={{ width: 130 }}>
                  <Num>{formatDate(d)}</Num>
                </td>
                <td>
                  <Num>{hoursText(h)}</Num>
                </td>
                <td>
                  <span class={`badge ${h.source === 'special' ? 'orange' : 'blue'}`}>{h.label || '—'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <SaveBar
        dirty={dirty}
        busy={busy}
        onReset={reset}
        onSave={() =>
          void save((d: WorkSchedule) => {
            const errors = validateSchedule(d);
            if (d.seasons.some((s) => !s.name.trim()) || d.specials.some((s) => !s.name.trim())) errors.push('هەموو وەرز و ماوەکان ناویان پێویستە');
            return errors[0] ?? null;
          })
        }
      />
    </>
  );
}
