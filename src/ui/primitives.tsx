/** 通用小组件：按钮、底部弹层、选择器。训练中的按钮至少 44px 高。 */
import { useEffect, useId, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import type { ReadinessColor } from '../schema/program';

type Variant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger' | 'ball';

// 深色主题：主按钮是亮色底 + 深色字（ink 在 index.css 里是亮色），其余按钮是半透明深色
const VARIANT: Record<Variant, string> = {
  primary: 'bg-ink text-canvas font-semibold active:bg-ink-soft disabled:bg-slate-200 disabled:text-slate-500',
  secondary: 'bg-slate-100 text-ink ring-1 ring-white/5 active:bg-slate-200 disabled:text-slate-500',
  ghost: 'text-ink active:bg-slate-100 disabled:text-slate-500',
  outline: 'bg-transparent text-ink ring-1 ring-slate-300 active:bg-slate-100 disabled:text-slate-500',
  danger: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 active:bg-rose-100',
  ball: 'bg-ball text-canvas font-semibold shadow-[0_8px_24px_-8px_var(--color-ball)] active:brightness-95',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  block,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; block?: boolean }) {
  const sizing = size === 'lg' ? 'min-h-14 px-5 text-lg' : size === 'sm' ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-4';
  return (
    <button
      type="button"
      className={`press inline-flex items-center justify-center gap-2 rounded-2xl font-medium disabled:cursor-not-allowed ${sizing} ${VARIANT[variant]} ${block ? 'w-full' : ''} ${className}`}
      {...props}
    />
  );
}

/** 卡片；i 给了就按顺序浮现（第 i 张晚 i × 50ms） */
export function Card({ children, className = '', i }: { children: ReactNode; className?: string; i?: number }) {
  return (
    <section className={`tile rounded-[22px] p-4 ${i !== undefined ? 'rise' : ''} ${className}`} style={i !== undefined ? ({ '--i': i } as CSSProperties) : undefined}>
      {children}
    </section>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="backdrop-in absolute inset-0 bg-black/65 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="sheet-in pb-safe relative max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-[#171a20] shadow-[0_-20px_60px_-20px_rgb(0_0_0/0.9)] ring-1 ring-white/[0.07]">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-300" aria-hidden />
        <div className="sticky top-0 z-10 flex items-center justify-between bg-[#171a20] px-5 pt-2 pb-2">
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="press -mr-2 min-h-11 min-w-11 rounded-full text-2xl leading-none text-slate-500" aria-label="关闭">
            ×
          </button>
        </div>
        <div className="px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`press min-h-11 rounded-xl px-2 text-sm font-medium ring-1 ${
            value === o.value ? 'bg-ink font-semibold text-canvas ring-ink' : 'bg-slate-50 text-slate-700 ring-white/5 active:bg-slate-100'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 0–10 打分（酸痛、session RPE） */
export function ScorePicker({ value, onChange, label, min = 0, max = 10 }: { value: number | null; onChange: (v: number) => void; label: string; min?: number; max?: number }) {
  const values = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-6 gap-2">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          aria-label={`${label} ${v}`}
          onClick={() => onChange(v)}
          className={`press num min-h-11 rounded-xl text-xl font-semibold ring-1 ${value === v ? 'bg-ink text-canvas ring-ink' : 'bg-slate-50 text-slate-700 ring-white/5 active:bg-slate-100'}`}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ value, onChange, label, step = 1, min = 0, unit }: { value: number; onChange: (v: number) => void; label: string; step?: number; min?: number; unit?: string }) {
  return (
    <div className="flex items-center rounded-xl bg-slate-50 ring-1 ring-white/5" aria-label={label} role="group">
      <button type="button" className="press min-h-11 min-w-11 rounded-xl text-xl text-slate-600 active:bg-slate-100" aria-label={`${label}减少`} onClick={() => onChange(Math.max(min, value - step))}>
        −
      </button>
      <span className="num min-w-10 text-center text-xl font-semibold" aria-live="polite">
        {value}
        {unit && <span className="ml-0.5 text-xs font-normal text-slate-500">{unit}</span>}
      </span>
      <button type="button" className="press min-h-11 min-w-11 rounded-xl text-xl text-slate-600 active:bg-slate-100" aria-label={`${label}增加`} onClick={() => onChange(value + step)}>
        +
      </button>
    </div>
  );
}

export const COLOR_STYLE: Record<ReadinessColor, { chip: string; label: string; solid: string }> = {
  GREEN: { chip: 'bg-emerald-100 text-emerald-800 ring-emerald-200', label: 'GREEN', solid: 'bg-green text-canvas' },
  YELLOW: { chip: 'bg-amber-100 text-amber-900 ring-amber-200', label: 'YELLOW', solid: 'bg-yellow text-canvas' },
  RED: { chip: 'bg-rose-100 text-rose-800 ring-rose-200', label: 'RED', solid: 'bg-red text-canvas' },
};

export function ColorChip({ color }: { color: ReadinessColor }) {
  return <span className={`num inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-semibold tracking-wider ring-1 ${COLOR_STYLE[color].chip}`}>{color}</span>;
}

export function Collapsible({ title, children, defaultOpen = false }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group" open={defaultOpen}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium text-slate-700">
        {title}
        <span className="text-slate-500 transition-transform group-open:rotate-90">›</span>
      </summary>
      <div className="pb-2">{children}</div>
    </details>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium text-slate-700">{label}</div>
      {children}
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function NumberInput({
  value,
  onChange,
  label,
  unit,
  step = 'any',
  className = '',
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  unit?: string;
  step?: string;
  className?: string;
}) {
  return (
    <label className={`flex min-h-11 items-center rounded-xl bg-slate-50 px-3 ring-1 ring-white/5 transition-shadow focus-within:ring-2 focus-within:ring-accent ${className}`}>
      <span className="sr-only">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="num w-full min-w-0 bg-transparent text-xl font-semibold outline-none"
      />
      {unit && <span className="ml-1 shrink-0 text-sm whitespace-nowrap text-slate-500">{unit}</span>}
    </label>
  );
}
