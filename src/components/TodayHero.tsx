/**
 * 今天页顶部：周数徽章 + 日期切换胶囊 + 手表同步状态；下面三个发光圆环（睡眠 / 状态 / 训练），
 * 页面顶部有一层随当天状态颜色变化的光晕。
 */
import { useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { addDays, monthDayLabel, weekdayLabel } from '../lib/date';
import { appDefaults } from '../schema/appDefaults';
import { clockTime, localDateOfMs, sleepBaseline, sleepPrefill, watchAlertReasons } from '../domain/health';
import { planCompletion } from '../domain/sessionProgress';
import { sessionLoad } from '../domain/stats';
import type { ReadinessColor } from '../schema/program';
import type { DayData } from '../hooks/useDayData';
import type { HealthView } from '../hooks/useHealth';
import { useCountUp } from '../hooks/useCountUp';
import { Ring } from './Ring';
import { SleepEditSheet } from './HealthSheets';

export const READINESS_VAR: Record<ReadinessColor, string> = { GREEN: 'var(--color-green)', YELLOW: 'var(--color-yellow)', RED: 'var(--color-red)' };

/**
 * 页面顶部的光晕：今天状态的颜色；还没检查时是青色。
 * z-index 为负、父元素不建层叠上下文，所以光晕画在内容后面，又不会把页面里的弹层压到底部导航下面。
 */
export function Ambient({ color }: { color: string }) {
  return (
    <div
      className="pointer-events-none absolute inset-x-0 -top-10 -z-10 h-80 transition-[background] duration-700"
      style={{ background: `radial-gradient(60% 55% at 50% 0%, color-mix(in oklab, ${color} 30%, transparent), transparent 72%)` }}
      aria-hidden
    />
  );
}

export function TodayHeader({ date, today, data, line }: { date: string; today: string; data: DayData | undefined; line: string }) {
  const navigate = useNavigate();
  const go = (d: string) => navigate(d === today ? '/' : `/day/${d}`);
  const week = data?.eff?.week;
  return (
    <header className="pt-3">
      <div className="flex items-center justify-between gap-2">
        <Link to="/plan" className="press num flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-lg font-semibold text-ink ring-1 ring-white/10" aria-label={week ? `W${week}，第 ${week} 周` : '计划外'}>
          {week ? `W${week}` : '—'}
        </Link>

        <div className="flex items-center rounded-full bg-slate-100/80 p-1 ring-1 ring-white/[0.06] backdrop-blur">
          <button type="button" onClick={() => go(addDays(date, -1))} className="press flex h-9 w-9 items-center justify-center rounded-full text-lg text-slate-600 active:bg-slate-200" aria-label="前一天">
            ‹
          </button>
          <label className="press relative flex h-9 min-w-24 items-center justify-center rounded-full bg-slate-200/70 px-4">
            <h1 className="text-[15px] font-semibold tracking-wide text-ink">{date === today ? '今天' : monthDayLabel(date)}</h1>
            <input
              type="date"
              value={date}
              aria-label="切换日期"
              onChange={(e) => e.target.value && go(e.target.value)}
              className="absolute inset-0 opacity-0"
            />
          </label>
          <button type="button" onClick={() => go(addDays(date, 1))} className="press flex h-9 w-9 items-center justify-center rounded-full text-lg text-slate-600 active:bg-slate-200" aria-label="后一天">
            ›
          </button>
        </div>

        <SyncBadge today={today} />
      </div>
      <div className="mt-3 flex items-center justify-center gap-2">
        <p className="text-sm font-medium text-slate-600" data-testid="day-line">
          {line || weekdayLabel(date)}
        </p>
        {date !== today && (
          <button type="button" onClick={() => navigate('/')} className="press rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-accent">
            回今天
          </button>
        )}
      </div>
    </header>
  );
}

/** 右上角：手表最近一次同步的时间（今天还没同步显示「未同步」） */
function SyncBadge({ today }: { today: string }) {
  const sync = useLiveQuery(() => db.settings.get('singleton').then((s) => s?.sync));
  const last = sync?.lastReceivedAt ?? null;
  const fresh = last !== null && localDateOfMs(last) === today;
  return (
    <Link
      to={fresh ? '/settings#sync' : '/help/sync'}
      className={`press flex h-11 items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 ring-white/[0.06] ${fresh ? 'bg-slate-100 text-slate-700' : 'bg-slate-100/60 text-slate-500'}`}
      aria-label={fresh ? `手表数据上次同步 ${clockTime(last!)}` : '手表数据今天未同步'}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
        <rect x="6.5" y="6" width="11" height="12" rx="3" />
        <path d="M9 6l.6-3h4.8l.6 3M9 18l.6 3h4.8l.6-3" />
      </svg>
      <span className="num text-sm">{fresh ? clockTime(last!) : '未同步'}</span>
      {fresh && <span className="h-1.5 w-1.5 rounded-full bg-green shadow-[0_0_6px_var(--color-green)]" aria-hidden />}
    </Link>
  );
}

function RingLabel({ children }: { children: string }) {
  return (
    <span className="caps mt-2 flex items-center gap-0.5 text-slate-600">
      {children}
      <span className="text-slate-500" aria-hidden>
        ›
      </span>
    </span>
  );
}

const hm = (minutes: number) => `${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, '0')}`;

/** 三个大圆环：睡眠（对比你平时）、状态（今天的颜色）、训练（今天做了多少 / 完成后的负荷） */
export function HeroRings({ data, health, onTraining }: { data: DayData; health: HealthView | undefined; onTraining: () => void }) {
  const [sleepOpen, setSleepOpen] = useState(false);
  const cfg = appDefaults.health;
  const sleep = health?.day?.sleep ?? null;
  const history = health?.history ?? [];
  const baseline = sleepBaseline(history, data.date, cfg)?.minutes ?? null;
  const sleepMax = baseline ?? 480;
  const sleepShown = useCountUp(sleep?.minutes ?? 0, 1100);

  // 状态
  const session = data.session;
  const readiness = session?.readiness ?? null;
  const isTraining = data.day?.kind === 'training';
  const hint = !readiness && isTraining ? statusHint(health, data.date) : null;

  // 训练
  const t = trainingRing(data);
  const tShown = useCountUp(t.number ?? 0, 1100);

  const size = 104;
  return (
    <section className="grid grid-cols-3 gap-1 pt-1" aria-label="今日概览">
      <button type="button" onClick={() => setSleepOpen(true)} className="press rise flex flex-col items-center" style={{ '--i': 0 } as CSSProperties}>
        <Ring value={sleep?.minutes ?? 0} max={sleepMax} color="var(--color-sleep)" size={size} dim={!sleep} ariaLabel={sleep ? `睡眠 ${hm(sleep.minutes)}，平时 ${hm(sleepMax)}` : '睡眠：没有数据'}>
          <span className="num text-[30px] leading-none font-bold text-ink">{sleep ? hm(sleepShown) : '—'}</span>
          <span className="mt-1 text-[11px] text-slate-500">{sleep ? (baseline ? `平时 ${hm(baseline)}` : '小时') : '没有数据'}</span>
        </Ring>
        <RingLabel>睡眠</RingLabel>
      </button>

      <button type="button" onClick={onTraining} className="press rise flex flex-col items-center" style={{ '--i': 1 } as CSSProperties}>
        <Ring value={readiness ? 1 : 0} max={1} color={readiness ? READINESS_VAR[readiness] : hint ? 'var(--color-yellow)' : 'var(--color-slate-500)'} size={size} dim={!readiness} tick={false} ariaLabel={readiness ? `今天状态 ${readiness}` : '今天状态：还没检查'}>
          {readiness ? (
            <span className="num text-[24px] leading-none font-bold tracking-wide" style={{ color: READINESS_VAR[readiness] }}>
              {readiness}
            </span>
          ) : (
            <span className="num text-[30px] leading-none font-bold text-slate-500">{data.day?.kind === 'rest' ? '休' : '—'}</span>
          )}
          <span className={`mt-1 text-[11px] ${hint ? 'text-amber-700' : 'text-slate-500'}`}>{readiness ? '已确认' : (hint ?? (isTraining ? '开练前检查' : data.day?.kind === 'rest' ? '休息日' : ''))}</span>
        </Ring>
        <RingLabel>状态</RingLabel>
      </button>

      <button type="button" onClick={onTraining} className="press rise flex flex-col items-center" style={{ '--i': 2 } as CSSProperties}>
        <Ring value={t.value} max={1} color={t.color} size={size} dim={t.dim} ariaLabel={t.aria}>
          <span className="num text-[30px] leading-none font-bold text-ink">
            {t.number !== null ? Math.round(tShown) : t.text}
            {t.number !== null && t.unit && <span className="ml-0.5 text-base text-slate-500">{t.unit}</span>}
          </span>
          <span className="mt-1 text-[11px] text-slate-500">{t.sub}</span>
        </Ring>
        <RingLabel>训练</RingLabel>
      </button>

      <SleepEditSheet open={sleepOpen} onClose={() => setSleepOpen(false)} date={data.date} sleep={sleep} />
    </section>
  );
}

/** 还没做开练前检查时，按睡眠和手表数据给一句提示（只是提示，颜色仍由问卷决定） */
function statusHint(health: HealthView | undefined, date: string): string | null {
  if (!health) return null;
  const cfg = appDefaults.health;
  if (watchAlertReasons(health.history, date, cfg).length) return '手表提示偏低';
  if (sleepPrefill(health.history, date, cfg).answer === 'poor') return '睡眠偏少';
  return null;
}

interface TrainingRing {
  value: number;
  color: string;
  dim: boolean;
  number: number | null;
  unit?: string;
  text: string;
  sub: string;
  aria: string;
}

function trainingRing(data: DayData): TrainingRing {
  const { day, session, plan } = data;
  const blue = 'var(--color-train)';
  const ball = 'var(--color-ball)';
  if (!day) return { value: 0, color: blue, dim: true, number: null, text: '—', sub: data.eff ? '已挪走' : '计划外', aria: '训练：今天没有训练' };
  if (day.kind === 'rest') return { value: 0, color: blue, dim: true, number: null, text: '休', sub: '休息日', aria: '训练：休息日' };
  if (day.kind === 'game') {
    const played = data.basketballOnDay.some((b) => b.type === 'game');
    return { value: played ? 1 : 0, color: ball, dim: !played, number: null, text: '赛', sub: played ? '已记录' : '比赛日', aria: '训练：比赛日' };
  }
  if (session?.status === 'replaced_by_basketball') return { value: 1, color: ball, dim: false, number: null, text: '🏀', sub: '被篮球替换', aria: '训练：被篮球替换' };
  if (session?.status === 'rested') return { value: 0, color: blue, dim: true, number: null, text: '休', sub: 'RED 休息', aria: '训练：RED 选择休息' };
  const { done, total } = plan ? planCompletion(plan, data.sessionLogs, session?.slotStates ?? {}) : { done: 0, total: 0 };
  if (session && (session.status === 'completed' || session.status === 'partial')) {
    const load = sessionLoad(session);
    return {
      value: session.status === 'completed' ? 1 : done / Math.max(1, total),
      color: blue,
      dim: false,
      number: load,
      text: '✓',
      sub: load !== null ? '负荷' : session.status === 'completed' ? '完成' : '部分完成',
      aria: `训练${session.status === 'completed' ? '完成' : '部分完成'}${load !== null ? `，负荷 ${load}` : ''}`,
    };
  }
  const pct = total ? Math.round((done / total) * 100) : 0;
  return { value: total ? done / total : 0, color: blue, dim: false, number: pct, unit: '%', text: '0', sub: session?.status === 'in_progress' ? '进行中' : day.label, aria: `训练进度 ${pct}%` };
}
