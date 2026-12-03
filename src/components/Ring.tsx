/**
 * 圆环和进度条。三个圆环用完全一样的几何：同样粗细的实线弧 + 低透明度灰色底圈；
 * 没有数据时只剩灰色底圈（不用虚线）。超过目标也只是满环（不用红色表示「超标」）。
 * 动效只用 transform 和 opacity：圆弧打开时转进来并淡入，进度条用 scaleX 伸长。
 */
import type { ReactNode } from 'react';
import { useMounted } from '../hooks/useMounted';

export const RING_TRACK = 'rgb(255 255 255 / 0.08)';

export function Ring({
  value,
  max,
  color = 'var(--color-ink)',
  size = 112,
  stroke = 8,
  ariaLabel,
  children,
  dim = false,
}: {
  value: number;
  max: number;
  /** CSS 颜色；默认是主文字色（白） */
  color?: string;
  size?: number;
  stroke?: number;
  ariaLabel: string;
  children?: ReactNode;
  /** 没有数据：只画灰色底圈 */
  dim?: boolean;
}) {
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  const pct = dim || max <= 0 ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="-rotate-90" role="img" aria-label={ariaLabel}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={RING_TRACK} strokeWidth={stroke} />
        {pct > 0 && (
          // 圆弧本身不做长度动画（那会逐帧重绘），打开时整段弧转进来并淡入
          <g className="arc-in">
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} />
          </g>
        )}
      </svg>
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>}
    </div>
  );
}

/** 进度条：打开时从 0 伸长到当前值（scaleX，不改宽度，不引起重新布局） */
export function GlowBar({ value, target, label, color = 'var(--color-ink)', className = 'mt-3' }: { value: number; target: number; label: string; color?: string; className?: string }) {
  const mounted = useMounted();
  const pct = Math.min(1, target > 0 ? value / target : 0);
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-white/[0.08] ${className}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={value}>
      <div
        className="h-full w-full origin-left rounded-full transition-transform duration-[var(--spring-sheet-ms)] ease-[var(--spring-sheet)]"
        style={{ transform: `scaleX(${mounted ? pct : 0})`, background: color }}
      />
    </div>
  );
}
