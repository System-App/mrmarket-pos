// Small, dependency-free charts for the dashboard and reports.
// Spec: thin columns (<= 24px) with a 4px rounded top and a square base,
// hairline solid grid, values in text colours, hover/focus tooltip per column,
// a legend whenever two series are shown, and a table view for every chart.
import type { ComponentChildren, RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Table2, ChartColumn } from 'lucide-preact';
import { formatNumber } from '../../core/money';
import { Money, Num } from './ui';

/** How chart values are shown: money (with د.ع, laid out like the rest of the app) or plain numbers. */
export type ValueKind = 'money' | 'number';
function valueView(n: number, kind: ValueKind): ComponentChildren {
  return kind === 'money' ? <Money value={n} /> : <Num>{formatNumber(n)}</Num>;
}
function valueText(n: number, kind: ValueKind): string {
  return kind === 'money' ? `${formatNumber(n)} د.ع` : formatNumber(n);
}

/** Series tones; good/warn/bad are status colours and always ship with a label. */
export type Tone = 'primary' | 'accent' | 'muted' | 'good' | 'warn' | 'bad';

export interface Series {
  name: string;
  values: number[];
  tone: Tone;
}

/** 1250000 -> "1.25M", 45000 -> "45K", 900 -> "900" */
export function compact(n: number): string {
  const a = Math.abs(n);
  const trim = (x: number) => String(Number(x.toFixed(2)));
  if (a >= 1_000_000) return trim(n / 1_000_000) + 'M';
  if (a >= 10_000) return trim(n / 1000) + 'K';
  return formatNumber(n);
}

function niceStep(max: number, ticks: number): number {
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const m = raw / pow;
  const nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
  return nice * pow;
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 600));
    ro.observe(el);
    setW(el.clientWidth || 600);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function columnPath(x: number, y: number, w: number, base: number, r = 4): string {
  const h = base - y;
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${base}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${base}Z`;
}

export function Legend({ series }: { series: { name: string; tone: Tone }[] }) {
  if (series.length < 2) return null;
  return (
    <div class="viz-legend">
      {series.map((s) => (
        <span key={s.name}>
          <i class={`viz-swatch ${s.tone}`} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

export function ColumnChart({
  labels,
  series,
  height = 220,
  kind = 'money',
  ariaLabel,
}: {
  labels: string[];
  series: Series[];
  height?: number;
  kind?: ValueKind;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const padL = 46;
  const padR = 8;
  const padT = 12;
  const padB = 26;
  const plotW = Math.max(50, width - padL - padR);
  const plotH = height - padT - padB;
  // An empty chart still gets a sensible scale (0 to 1,000 for money).
  const max = Math.max(kind === 'money' ? 1000 : 4, ...series.flatMap((s) => s.values));
  const step = Math.max(1, niceStep(max, 4));
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const band = plotW / Math.max(1, labels.length);
  const n = series.length;
  const gap = 2;
  const barW = Math.max(3, Math.min(24, (band * 0.72 - gap * (n - 1)) / n));
  const groupW = barW * n + gap * (n - 1);
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const base = padT + plotH;
  const labelEvery = Math.max(1, Math.ceil(34 / band));

  const tip = active !== null ? { x: padL + band * active + band / 2, items: series.map((s) => ({ ...s, v: s.values[active] ?? 0 })) } : null;

  return (
    <div class="viz" ref={ref} dir="ltr">
      <svg width={width} height={height} role="img" aria-label={ariaLabel} onPointerLeave={() => setActive(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={padL + plotW} y1={y(t)} y2={y(t)} class="viz-grid" />
            <text x={padL - 8} y={y(t) + 4} class="viz-tick" text-anchor="end">
              {compact(t)}
            </text>
          </g>
        ))}
        {labels.map((label, i) => {
          const gx = padL + band * i + (band - groupW) / 2;
          return (
            <g key={i} class={active === i ? 'viz-col on' : active !== null ? 'viz-col dim' : 'viz-col'}>
              {series.map((s, j) => (
                <path key={j} d={columnPath(gx + j * (barW + gap), y(s.values[i] ?? 0), barW, base)} class={`viz-mark ${s.tone}`} />
              ))}
              {i % labelEvery === 0 && (
                <text x={padL + band * i + band / 2} y={height - 8} class="viz-tick" text-anchor="middle">
                  {label}
                </text>
              )}
              <rect
                x={padL + band * i}
                y={padT}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${label}: ${series.map((s) => `${s.name} ${valueText(s.values[i] ?? 0, kind)}`).join('، ')}`}
                onPointerEnter={() => setActive(i)}
                onPointerMove={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              />
            </g>
          );
        })}
        <line x1={padL} x2={padL + plotW} y1={base} y2={base} class="viz-axis" />
      </svg>
      {tip && (
        <div class="viz-tip" style={{ left: Math.min(Math.max(tip.x, 90), width - 90), top: 0 }} dir="rtl">
          <div class="viz-tip-title">{labels[active!]}</div>
          {tip.items.map((it) => (
            <div key={it.name} class="viz-tip-row">
              <i class={`viz-key ${it.tone}`} />
              <b>{valueView(it.v, kind)}</b>
              {n > 1 && <span>{it.name}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Horizontal ranked bars; every bar carries its value at the tip. */
export function BarList({
  rows,
  kind = 'money',
  tone = 'primary',
  empty = 'هیچ داتایەک نییە',
}: {
  rows: { key: string; label: ComponentChildren; value: number; hint?: ComponentChildren }[];
  kind?: ValueKind;
  tone?: Tone;
  empty?: string;
}) {
  if (rows.length === 0) return <div class="empty" style={{ padding: 20 }}>{empty}</div>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div class="barlist">
      {rows.map((r) => (
        <div key={r.key} class="barlist-row" tabIndex={0}>
          <div class="barlist-label">
            <div class="ellipsis">{r.label}</div>
            {r.hint && <div class="hint">{r.hint}</div>}
          </div>
          <div class="barlist-track">
            <div class={`barlist-bar viz-fill ${tone}`} style={{ width: `${Math.max(0.5, (Math.max(0, r.value) / max) * 100)}%` }} />
            <span class="barlist-value">{valueView(r.value, kind)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** One whole split into parts (thin segmented bar + legend with amounts). */
export function SplitBar({ parts, kind = 'money' }: { parts: { name: string; value: number; tone: Tone }[]; kind?: ValueKind }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  return (
    <div>
      <div class="splitbar" role="img" aria-label={parts.map((p) => `${p.name} ${valueText(p.value, kind)}`).join('، ')}>
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => <div key={p.name} class={`viz-fill ${p.tone}`} style={{ flexGrow: p.value }} title={`${p.name}: ${valueText(p.value, kind)}`} />)}
      </div>
      <div class="splitbar-legend">
        {parts.map((p) => (
          <div key={p.name}>
            <i class={`viz-swatch ${p.tone}`} />
            <span class="muted">{p.name}</span>
            <b>{valueView(p.value, kind)}</b>
            {total > 0 && <span class="faint num">{Math.round((Math.max(0, p.value) / total) * 100)}%</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Card with a title and a chart/table switch, so every chart has a table view. */
export function ChartCard({
  title,
  chart,
  table,
  extra,
}: {
  title: ComponentChildren;
  chart: ComponentChildren;
  table?: ComponentChildren;
  extra?: ComponentChildren;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <div class="card">
      <div class="card-head">
        <span class="grow">{title}</span>
        {extra}
        {table && (
          <button class="btn ghost icon sm" onClick={() => setAsTable((v) => !v)} title={asTable ? 'هێڵکاری' : 'خشتە'} aria-label={asTable ? 'پیشاندانی هێڵکاری' : 'پیشاندانی خشتە'}>
            {asTable ? <ChartColumn size={18} /> : <Table2 size={18} />}
          </button>
        )}
      </div>
      <div class="card-body">{asTable && table ? <div class="viz-table">{table}</div> : chart}</div>
    </div>
  );
}
