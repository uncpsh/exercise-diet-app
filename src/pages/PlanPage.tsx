/** 6 周日历：每天的训练日类型和完成状态（SPEC 第 6 节） */
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { program } from '../data/program';
import { useToday } from '../hooks/useToday';
import { dayStatus, effectiveDay, primarySession, type DayStatus } from '../domain/calendar';
import { diffDays, shortDate, weekdayLabel } from '../lib/date';
import { weekDates } from '../domain/calendar';
import { LargeTitle } from '../components/LargeTitle';

const STATUS_STYLE: Record<DayStatus, string> = {
  completed: 'bg-emerald-100 text-emerald-800',
  partial: 'bg-teal-50 text-teal-800',
  replaced: 'bg-ball-soft text-ink',
  rested: 'bg-slate-100 text-slate-600',
  in_progress: 'bg-accent-soft text-accent',
  unrecorded: 'bg-slate-50 text-slate-500',
  upcoming: 'bg-white text-slate-700',
  rest: 'bg-slate-50 text-slate-500',
  game: 'bg-ball-soft text-ink',
  moved_away: 'bg-slate-50 text-slate-500',
};

const STATUS_SHORT: Record<DayStatus, string> = {
  completed: '完成',
  partial: '部分',
  replaced: '篮球',
  rested: '休息',
  in_progress: '进行中',
  unrecorded: '未记录',
  upcoming: '',
  rest: '休',
  game: '比赛',
  moved_away: '已挪走',
};

export function PlanPage() {
  const today = useToday();
  const data = useLiveQuery(async () => ({ sessions: await db.sessions.toArray(), moves: await db.dayMoves.toArray() }));
  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="pt-4">
        <LargeTitle title={program.name} />
        <p className="text-sm text-slate-500">
          {shortDate(program.startDate)} – {shortDate(program.endDate)}{program.gameDate ? ` · 比赛日 ${shortDate(program.gameDate)}` : ''}
        </p>
      </header>
      <div className="grid grid-cols-[2.25rem_repeat(7,minmax(0,1fr))] gap-1 text-center text-xs text-slate-500">
        <span />
        {['一', '二', '三', '四', '五', '六', '日'].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      {program.weeks.map((w) => (
        <div key={w.week} className="grid grid-cols-[2.25rem_repeat(7,minmax(0,1fr))] gap-1">
          <div className="flex flex-col items-center justify-center text-xs font-semibold text-slate-600">
            W{w.week}
            {w.label && <span className="text-[10px] font-normal text-slate-500">{w.label.slice(0, 2)}</span>}
          </div>
          {weekDates(w.startDate).map((date) => {
            const eff = effectiveDay(program, date, data?.moves ?? []);
            if (!eff) return <span key={date} />;
            const day = eff.dayId ? program.days[eff.dayId]! : null;
            const session = data ? primarySession(data.sessions, date) : undefined;
            const status = dayStatus(program, eff, session, today);
            const code = !day
              ? '—'
              : day.kind === 'game'
                ? '赛'
                : day.kind === 'rest'
                  ? '休'
                  : day.loadType === 'taper' && program.gameDate
                    ? `赛-${diffDays(date, program.gameDate)}`
                    : day.label.replace(' 日', '');
            return (
              <Link
                key={date}
                to={date === today ? '/' : `/day/${date}`}
                aria-label={`${shortDate(date)} ${weekdayLabel(date)} ${day?.label ?? '已挪走'} ${STATUS_SHORT[status]}`}
                data-date={date}
                data-status={status}
                className={`press flex min-h-16 flex-col items-center justify-center rounded-xl px-0.5 py-1 ${STATUS_STYLE[status]} ${date === today ? 'ring-2 ring-accent shadow-[0_0_18px_-4px_var(--color-accent)]' : 'ring-1 ring-hair/[0.05]'}`}
              >
                <span className="text-[10px] opacity-70">{shortDate(date)}</span>
                <span className="text-sm leading-tight font-bold">{code}</span>
                <span className="text-[10px] leading-tight">{STATUS_SHORT[status]}</span>
              </Link>
            );
          })}
        </div>
      ))}
      <p className="text-xs text-slate-500">点任意一天查看处方和记录，也可以补记。漏掉的训练日只显示「未记录」，计划原则是不补课。</p>
    </main>
  );
}
