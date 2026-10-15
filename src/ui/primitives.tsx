/** 通用小组件：按钮、底部弹层、选择器。训练中的按钮至少 44px 高。 */
import { useEffect, useId, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { ReadinessColor } from '../schema/program';

type Variant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger' | 'ball';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-ink text-white active:bg-ink-soft disabled:bg-slate-300',
  secondary: 'bg-white text-ink ring-1 ring-slate-200 active:bg-slate-50 disabled:text-slate-400',
  ghost: 'text-ink active:bg-slate-200/60 disabled:text-slate-400',
  outline: 'bg-transparent text-ink ring-1 ring-slate-300 active:bg-slate-100 disabled:text-slate-400',
  danger: 'bg-white text-rose-700 ring-1 ring-rose-200 active:bg-rose-50',
  ball: 'bg-ball text-white active:brightness-95',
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
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:cursor-not-allowed ${sizing} ${VARIANT[variant]} ${block ? 'w-full' : ''} ${className}`}
      {...props}
    />
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 ${className}`}>{children}</section>;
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
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="sheet-in pb-safe relative max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-white px-5 pt-4 pb-2">
          <h2 id={titleId} className="text-lg font-semibold text-ink">
            {title}
          </h2>
          <button type="button" onClick={onClose} className="-mr-2 min-h-11 min-w-11 rounded-full text-2xl leading-none text-slate-400" aria-label="关闭">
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
          className={`min-h-11 rounded-xl px-2 text-sm font-medium ring-1 transition-colors ${
            value === o.value ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-700 ring-slate-200 active:bg-slate-50'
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
          className={`min-h-11 rounded-xl text-base font-semibold tabular-nums ring-1 ${value === v ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-700 ring-slate-200 active:bg-slate-50'}`}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ value, onChange, label, step = 1, min = 0, unit }: { value: number; onChange: (v: number) => void; label: string; step?: number; min?: number; unit?: string }) {
  return (
    <div className="flex items-center rounded-xl ring-1 ring-slate-200" aria-label={label} role="group">
      <button type="button" className="min-h-11 min-w-11 text-xl text-slate-600 active:bg-slate-100" aria-label={`${label}减少`} onClick={() => onChange(Math.max(min, value - step))}>
        −
      </button>
      <span className="min-w-10 text-center text-base font-semibold tabular-nums" aria-live="polite">
        {value}
        {unit && <span className="ml-0.5 text-xs font-normal text-slate-500">{unit}</span>}
      </span>
      <button type="button" className="min-h-11 min-w-11 text-xl text-slate-600 active:bg-slate-100" aria-label={`${label}增加`} onClick={() => onChange(value + step)}>
        +
      </button>
    </div>
  );
}

export const COLOR_STYLE: Record<ReadinessColor, { chip: string; label: string; solid: string }> = {
  GREEN: { chip: 'bg-emerald-100 text-emerald-800 ring-emerald-200', label: 'GREEN', solid: 'bg-emerald-600 text-white' },
  YELLOW: { chip: 'bg-amber-100 text-amber-900 ring-amber-200', label: 'YELLOW', solid: 'bg-amber-500 text-white' },
  RED: { chip: 'bg-rose-100 text-rose-800 ring-rose-200', label: 'RED', solid: 'bg-rose-600 text-white' },
};

export function ColorChip({ color }: { color: ReadinessColor }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${COLOR_STYLE[color].chip}`}>{color}</span>;
}

export function Collapsible({ title, children, defaultOpen = false }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details className="group" open={defaultOpen}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium text-slate-700">
        {title}
        <span className="text-slate-400 transition-transform group-open:rotate-90">›</span>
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
    <label className={`flex min-h-11 items-center rounded-xl bg-white px-3 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-accent ${className}`}>
      <span className="sr-only">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="w-full min-w-0 bg-transparent text-base font-semibold tabular-nums outline-none"
      />
      {unit && <span className="ml-1 text-sm text-slate-500">{unit}</span>}
    </label>
  );
}
