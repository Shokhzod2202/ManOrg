'use client';
/**
 * Decided 2026-12-11 (owner): the console's statistics charts, plain SVG/HTML with no library.
 * Thin marks, 2px lines, a 10% area wash, hairline grid, a crosshair tooltip on lines and a
 * per-column tooltip on bars, and a table view under every chart so no value needs hovering.
 * Series colours (validated for colour-blind separation): Haydar blue, orange, aqua, in order.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';

export const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)'];

/** 1,284 / 12.9K / 4.2M */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString('en-US');
}

function niceMax(v: number): number {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(
      ([e]) => e && setW(Math.max(240, Math.floor(e.contentRect.width))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const dayLabel = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="table-view">
      <summary>Show as table</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={h} className={i ? 'num' : ''}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r[0])}>
                {r.map((c, i) => (
                  <td key={i} className={i ? 'num' : ''}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const PAD = { l: 44, r: 12, t: 12, b: 26 };

/** One series over days: a 2px line with a light wash, a crosshair and a tooltip. */
export function AreaChart({
  data,
  label,
  format = compact,
  height = 200,
}: {
  data: { day: string; value: number }[];
  label: string;
  format?: (n: number) => string;
  height?: number;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const iw = width - PAD.l - PAD.r;
  const ih = height - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (data.length < 2 ? iw / 2 : (i * iw) / (data.length - 1));
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join('');
  const area = `${line}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(data.length / Math.max(2, Math.floor(iw / 70)));
  const last = data.length - 1;
  const h = hover !== null && data[hover] ? hover : null;
  const hd = h !== null ? data[h]! : null;
  return (
    <div className="chart" ref={ref}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`${label}, ${data.length} days`}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.round(((e.clientX - r.left - PAD.l) / iw) * (data.length - 1));
          setHover(Math.min(last, Math.max(0, i)));
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={PAD.l - 6} y={y(t) + 4} textAnchor="end">
              {compact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          i % every === 0 || i === last ? (
            <text
              key={d.day}
              className="tick"
              x={x(i)}
              y={height - 6}
              textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}
            >
              {i === last ? 'Today' : dayLabel(d.day)}
            </text>
          ) : null,
        )}
        <path d={area} fill="var(--s1)" opacity={0.1} />
        <path d={line} fill="none" stroke="var(--s1)" strokeWidth={2} strokeLinejoin="round" />
        {h !== null ? (
          <>
            <line className="cross" x1={x(h)} x2={x(h)} y1={PAD.t} y2={PAD.t + ih} />
            <circle
              cx={x(h)}
              cy={y(hd!.value)}
              r={4.5}
              fill="var(--s1)"
              stroke="var(--card)"
              strokeWidth={2}
            />
          </>
        ) : (
          <circle
            cx={x(last)}
            cy={y(data[last]?.value ?? 0)}
            r={4.5}
            fill="var(--s1)"
            stroke="var(--card)"
            strokeWidth={2}
          />
        )}
      </svg>
      {h !== null ? (
        <div
          className="tip"
          style={{ left: Math.min(width - 150, Math.max(0, x(h) - 70)), top: 0 }}
          role="status"
        >
          <strong>{format(hd!.value)}</strong>
          <span>{dayLabel(hd!.day)}</span>
        </div>
      ) : null}
      <TableView head={['Day', label]} rows={data.map((d) => [d.day, format(d.value)]).reverse()} />
    </div>
  );
}

/** Columns stacked by series (e.g. new organizations per week by kind), with a legend. */
export function StackedColumns({
  data,
  series,
  xLabel,
  height = 200,
}: {
  data: { x: string; values: number[] }[];
  series: string[];
  xLabel: (x: string) => string;
  height?: number;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.values.reduce((a, b) => a + b, 0))));
  const iw = width - PAD.l - PAD.r;
  const ih = height - PAD.t - PAD.b;
  const band = iw / Math.max(1, data.length);
  const bw = Math.min(24, band * 0.6);
  const y = (v: number) => PAD.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  return (
    <div className="chart" ref={ref}>
      <div className="legend">
        {series.map((s, i) => (
          <span key={s}>
            <i style={{ background: SERIES[i] }} />
            {s}
          </span>
        ))}
      </div>
      <svg width={width} height={height} role="img" aria-label={series.join(', ')}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={PAD.l - 6} y={y(t) + 4} textAnchor="end">
              {compact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.l + band * i + band / 2;
          let base = 0;
          const top = d.values.reduce((a, b) => a + b, 0);
          const parts = d.values.map((v, s) => {
            if (!v) return null;
            const y0 = y(base);
            base += v;
            const y1 = y(base);
            const isTop = base === top;
            const hgt = Math.max(1, y0 - y1 - (isTop ? 0 : 2));
            const r = isTop ? Math.min(4, hgt) : 0;
            const xl = cx - bw / 2;
            const yt = y0 - hgt;
            const d_ = r
              ? `M${xl},${y0}V${yt + r}Q${xl},${yt} ${xl + r},${yt}H${xl + bw - r}Q${xl + bw},${yt} ${xl + bw},${yt + r}V${y0}Z`
              : `M${xl},${y0}V${yt}H${xl + bw}V${y0}Z`;
            return (
              <path
                key={s}
                d={d_}
                fill={SERIES[s]}
                opacity={hover === null || hover === i ? 1 : 0.55}
              />
            );
          });
          return (
            <g key={d.x}>
              {parts}
              <rect
                x={PAD.l + band * i}
                y={PAD.t}
                width={band}
                height={ih}
                fill="transparent"
                tabIndex={0}
                aria-label={`${xLabel(d.x)}: ${series.map((s, k) => `${s} ${d.values[k]}`).join(', ')}`}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
              {i % Math.ceil(data.length / Math.max(2, Math.floor(iw / 60))) === 0 ? (
                <text className="tick" x={cx} y={height - 6} textAnchor="middle">
                  {xLabel(d.x)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] ? (
        <div
          className="tip"
          style={{
            left: Math.min(width - 170, Math.max(0, PAD.l + band * hover + band / 2 - 80)),
            top: 24,
          }}
          role="status"
        >
          <span>{xLabel(data[hover]!.x)}</span>
          {series.map((s, k) => (
            <span key={s} className="tip-row">
              <i style={{ background: SERIES[k] }} />
              <strong>{data[hover]!.values[k]}</strong> {s}
            </span>
          ))}
        </div>
      ) : null}
      <TableView
        head={['Week', ...series]}
        rows={data.map((d) => [xLabel(d.x), ...d.values]).reverse()}
      />
    </div>
  );
}

/** Ranked horizontal bars with the value at the tip; for top lists. */
export function BarList({
  items,
  format = compact,
  empty = 'Nothing yet.',
}: {
  items: { key: string; label: ReactNode; value: number; note?: string }[];
  format?: (n: number) => string;
  empty?: string;
}) {
  if (!items.length) return <p className="muted small">{empty}</p>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="barlist">
      {items.map((i) => (
        <li key={i.key} title={i.note}>
          <div className="barlist-label">{i.label}</div>
          <div className="barlist-track">
            <div className="barlist-bar" style={{ width: `${(i.value / max) * 100}%` }} />
            <span className="barlist-value">{format(i.value)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A tiny trend line for a stat tile (de-emphasised, last point in the accent). */
export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const w = 96;
  const h = 28;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [
    (i * (w - 6)) / (values.length - 1) + 3,
    h - 3 - (v / max) * (h - 6),
  ]);
  const last = pts[pts.length - 1]!;
  return (
    <svg width={w} height={h} aria-hidden className="spark">
      <polyline
        points={pts.map((p) => p.join(',')).join(' ')}
        fill="none"
        stroke="var(--muted-line)"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <circle cx={last[0]} cy={last[1]} r={3} fill="var(--s1)" />
    </svg>
  );
}

export function StatTile({
  label,
  value,
  hint,
  trend,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  trend?: number[];
  tone?: 'warn' | 'bad';
}) {
  return (
    <div className={`tile ${tone ?? ''}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-row">
        <div className="tile-value">{value}</div>
        {trend ? <Sparkline values={trend} /> : null}
      </div>
      {hint ? <div className="tile-hint">{hint}</div> : null}
    </div>
  );
}
