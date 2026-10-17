/**
 * 发光圆环：打开时从 0 转到当前值，弧线带渐变和外发光，末端有一个亮点。
 * 超过目标也只是满环（不用红色表示「超标」）。
 */
import { useId, type ReactNode } from 'react';
import { useMounted } from '../hooks/useCountUp';

export function Ring({
  value,
  max,
  color,
  size = 112,
  stroke = 9,
  ariaLabel,
  children,
  tick = true,
  dim = false,
  duration = 1200,
}: {
  value: number;
  max: number;
  /** CSS 颜色，如 var(--color-sleep) */
  color: string;
  size?: number;
  stroke?: number;
  ariaLabel: string;
  children?: ReactNode;
  /** 弧线末端的小亮点 */
  tick?: boolean;
  /** 没有数据：只画底圈（虚线） */
  dim?: boolean;
  /** 弧线变化的过渡时间（毫秒）；倒计时这类每秒都变的用短一点的匀速过渡 */
  duration?: number;
}) {
  const id = useId().replace(/:/g, '');
  const mounted = useMounted();
  const r = (size - stroke) / 2 - 3;
  const c = 2 * Math.PI * r;
  const pct = dim || max <= 0 ? 0 : Math.max(0, Math.min(1, value / max));
  const shown = mounted ? pct : 0;
  const ease = duration < 600 ? 'linear' : 'cubic-bezier(0.22, 1, 0.36, 1)';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="-rotate-90 overflow-visible" role="img" aria-label={ariaLabel}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={color} />
            <stop offset="100%" stopColor={`color-mix(in oklab, ${color} 78%, white)`} />
          </linearGradient>
        </defs>
        {/* 底圈带一点这项指标的颜色，值为 0 时也看得出是哪一项 */}
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`color-mix(in oklab, ${color} ${dim ? 22 : 16}%, rgb(255 255 255 / 0.05))`} strokeWidth={stroke} strokeDasharray={dim ? '2 6' : undefined} />
        {!dim && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={`url(#g${id})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${c * shown} ${c}`}
            // 值为 0 时隐藏（圆头线帽会画出一个点）
            opacity={pct === 0 ? 0 : 1}
            style={{ transition: `stroke-dasharray ${duration}ms ${ease}`, filter: `drop-shadow(0 0 6px color-mix(in oklab, ${color} 55%, transparent))` }}
          />
        )}
        {!dim && tick && pct > 0.02 && (
          <g style={{ transform: `rotate(${shown * 360}deg)`, transformOrigin: 'center', transformBox: 'view-box', transition: `transform ${duration}ms ${ease}` }}>
            <circle cx={size / 2 + r} cy={size / 2} r={stroke / 2 - 2.5} fill="white" opacity={0.9} />
          </g>
        )}
      </svg>
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>}
    </div>
  );
}

/** 发光进度条：打开时从 0 长到当前值 */
export function GlowBar({ value, target, label, color, className = 'mt-3' }: { value: number; target: number; label: string; color: string; className?: string }) {
  const mounted = useMounted();
  const pct = Math.min(100, target > 0 ? (value / target) * 100 : 0);
  return (
    <div className={`h-2 rounded-full bg-white/[0.07] ${className}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={target} aria-valuenow={value}>
      <div
        className="h-full rounded-full transition-[width] duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ width: `${mounted ? pct : 0}%`, background: `linear-gradient(90deg, color-mix(in oklab, ${color} 70%, transparent), ${color})`, boxShadow: pct > 0 ? `0 0 12px -1px ${color}` : undefined }}
      />
    </div>
  );
}
