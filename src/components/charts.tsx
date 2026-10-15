/**
 * 轻量 SVG 图表：折线（可带散点）和堆叠柱。
 * 规格按 dataviz 方法：2px 线、r=4 标记带 2px 表面描边、柱宽 ≤ 24px、顶端 4px 圆角、段间 2px 间隙，
 * 网格线细且浅；点按 / 悬停显示提示，数值同时能在表格里看到。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** 3–5 个整齐刻度 */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.05);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  // 最上面的刻度必须不低于最大值，柱顶和端点标签才不会被裁掉
  for (let v = start; ticks.length === 0 || ticks[ticks.length - 1]! < max; v += step) ticks.push(Math.round(v * 100) / 100);
  if (ticks.length < 2) ticks.push(Math.round((start + step) * 100) / 100);
  return ticks;
}

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x - 70, 0), width - 140);
  return (
    <div className="pointer-events-none absolute top-0 z-10 w-[140px] rounded-lg bg-white px-2.5 py-1.5 text-xs shadow-md ring-1 ring-black/10" style={{ left }} role="status">
      {children}
    </div>
  );
}

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  kind: 'line' | 'dots';
  points: { x: number; y: number }[];
}

export function LineChart({
  series,
  xLabel,
  unit,
  height = 180,
  ariaLabel,
}: {
  series: LineSeries[];
  xLabel: (x: number) => string;
  unit: string;
  height?: number;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const all = useMemo(() => series.flatMap((s) => s.points), [series]);
  const m = { top: 14, right: 44, bottom: 22, left: 36 };
  const innerW = Math.max(10, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;

  const { xMin, xMax, ticks } = useMemo(() => {
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    let lo = Math.min(...xs);
    let hi = Math.max(...xs);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
    return { xMin: lo, xMax: hi, ticks: niceTicks(Math.min(...ys), Math.max(...ys)) };
  }, [all]);
  const yMin = ticks[0]!;
  const yMax = ticks[ticks.length - 1]!;
  const sx = (x: number) => m.left + ((x - xMin) / (xMax - xMin)) * innerW;
  const sy = (y: number) => m.top + (1 - (y - yMin) / (yMax - yMin || 1)) * innerH;
  const xs = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b);

  function pick(clientX: number, rect: DOMRect) {
    const px = clientX - rect.left;
    let best = xs[0] ?? null;
    for (const x of xs) if (Math.abs(sx(x) - px) < Math.abs(sx(best!) - px)) best = x;
    setActive(best);
  }

  const line = series.find((s) => s.kind === 'line' && s.points.length > 0);
  const end = line?.points[line.points.length - 1];

  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={ariaLabel}
        className="touch-pan-y"
        onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.left} x2={width - m.right} y1={sy(t)} y2={sy(t)} stroke="var(--viz-grid)" strokeWidth={1} />
            <text x={m.left - 6} y={sy(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--viz-muted)" className="tabular-nums">
              {fmt(t)}
            </text>
          </g>
        ))}
        <text x={m.left} y={height - 6} fontSize={11} fill="var(--viz-muted)">
          {xLabel(xMin)}
        </text>
        {xMax !== xMin && (
          <text x={width - m.right} y={height - 6} fontSize={11} fill="var(--viz-muted)" textAnchor="end">
            {xLabel(xs[xs.length - 1] ?? xMax)}
          </text>
        )}
        {active !== null && <line x1={sx(active)} x2={sx(active)} y1={m.top} y2={m.top + innerH} stroke="var(--viz-axis)" strokeWidth={1} />}
        {series.map((s) =>
          s.kind === 'line' ? (
            <g key={s.key}>
              {s.points.length > 1 && (
                <path
                  d={s.points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)},${sy(p.y)}`).join('')}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {s.points.map((p) => (
                <circle key={p.x} cx={sx(p.x)} cy={sy(p.y)} r={active === p.x ? 5 : 4} fill={s.color} stroke="var(--viz-surface)" strokeWidth={2} />
              ))}
            </g>
          ) : (
            <g key={s.key}>
              {s.points.map((p) => (
                <circle key={p.x} cx={sx(p.x)} cy={sy(p.y)} r={4} fill={s.color} stroke="var(--viz-surface)" strokeWidth={2} />
              ))}
            </g>
          ),
        )}
        {end && (
          <text x={sx(end.x) + 8} y={sy(end.y)} dy="0.32em" fontSize={12} fontWeight={600} fill="var(--viz-text)">
            {fmt(end.y)}
          </text>
        )}
      </svg>
      {active !== null && (
        <Tooltip x={sx(active)} width={width}>
          <div className="text-slate-500">{xLabel(active)}</div>
          {series.map((s) => {
            const p = s.points.find((q) => q.x === active);
            if (!p) return null;
            return (
              <div key={s.key} className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} aria-hidden />
                <span className="font-semibold text-slate-900 tabular-nums">
                  {fmt(p.y)} {unit}
                </span>
                <span className="text-slate-500">{s.label}</span>
              </div>
            );
          })}
        </Tooltip>
      )}
    </div>
  );
}

export interface StackSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

export function StackedColumns({
  categories,
  series,
  height = 200,
  ariaLabel,
  highlight,
}: {
  categories: string[];
  series: StackSeries[];
  height?: number;
  ariaLabel: string;
  /** 只在这一根柱子顶上标总数（其余看提示或表格） */
  highlight?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const m = { top: 18, right: 8, bottom: 22, left: 40 };
  const innerW = Math.max(10, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const totals = categories.map((_, i) => series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
  const ticks = niceTicks(0, Math.max(1, ...totals));
  const yMax = ticks[ticks.length - 1]!;
  const band = innerW / categories.length;
  const barW = Math.min(24, band * 0.6);
  const sy = (v: number) => m.top + innerH - (v / yMax) * innerH;
  const GAP = 2;

  return (
    <div ref={ref} className="relative select-none" style={{ height }}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.left} x2={width - m.right} y1={sy(t)} y2={sy(t)} stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth={1} />
            <text x={m.left - 6} y={sy(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--viz-muted)" className="tabular-nums">
              {t >= 1000 ? `${t / 1000}k` : t}
            </text>
          </g>
        ))}
        {categories.map((c, i) => {
          const cx = m.left + band * i + band / 2;
          let base = 0;
          const segs = series
            .map((s) => {
              const v = s.values[i] ?? 0;
              const seg = { key: s.key, color: s.color, from: base, to: base + v };
              base += v;
              return seg;
            })
            .filter((s) => s.to > s.from);
          return (
            <g key={c} onPointerDown={() => setActive(i)} onPointerEnter={() => setActive(i)} opacity={active === null || active === i ? 1 : 0.55}>
              <rect x={m.left + band * i} y={m.top} width={band} height={innerH} fill="transparent" />
              {segs.map((s, j) => {
                const top = j === segs.length - 1;
                const y0 = sy(s.from) - (j > 0 ? GAP : 0);
                const y1 = sy(s.to);
                const h = Math.max(0, y0 - y1);
                if (h <= 0) return null;
                const x = cx - barW / 2;
                const r = top ? Math.min(4, h) : 0;
                const d = `M${x},${y0}V${y1 + r}${r ? `Q${x},${y1} ${x + r},${y1}` : ''}H${x + barW - r}${r ? `Q${x + barW},${y1} ${x + barW},${y1 + r}` : ''}V${y0}Z`;
                return <path key={s.key} d={d} fill={s.color} />;
              })}
              {i === highlight && totals[i]! > 0 && (
                <text x={cx} y={sy(totals[i]!) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--viz-text)">
                  {totals[i]}
                </text>
              )}
              <text x={cx} y={height - 6} textAnchor="middle" fontSize={11} fill="var(--viz-muted)">
                {c}
              </text>
            </g>
          );
        })}
      </svg>
      {active !== null && (
        <Tooltip x={m.left + band * active + band / 2} width={width}>
          <div className="text-slate-500">{categories[active]}</div>
          <div className="font-semibold text-slate-900 tabular-nums">合计 {totals[active]}</div>
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-sm" style={{ background: s.color }} aria-hidden />
              <span className="font-semibold text-slate-900 tabular-nums">{s.values[active] ?? 0}</span>
              <span className="text-slate-500">{s.label}</span>
            </div>
          ))}
        </Tooltip>
      )}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; kind: 'bar' | 'line' | 'dot' }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          {i.kind === 'bar' && <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />}
          {i.kind === 'line' && <span className="inline-block h-0.5 w-4 rounded" style={{ background: i.color }} aria-hidden />}
          {i.kind === 'dot' && <span className="inline-block h-2 w-2 rounded-full" style={{ background: i.color }} aria-hidden />}
          {i.label}
        </li>
      ))}
    </ul>
  );
}
