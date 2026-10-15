/** 「今天」页，也用于查看任意一天（/day/:date）——SPEC 4.1 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { program } from '../data/program';
import { db, deleteBasketballLog, getOrCreatePlannedSession, startSession, undoMove, updateSession } from '../db';
import { useToday } from '../hooks/useToday';
import { useDayData, type DayData } from '../hooks/useDayData';
import { isValidIsoDate, monthDayLabel, shortDate, weekdayLabel } from '../lib/date';
import { activeSlots, type PlannedSlot } from '../domain/adjust';
import { DAY_STATUS_LABEL } from '../domain/calendar';
import { basketballLoad, sessionLoad, totalJumpContacts } from '../domain/stats';
import { formatRange } from '../domain/format';
import type { LoadType } from '../schema/program';
import type { Session } from '../schema/userData';
import { useBasketballSheet } from '../components/BasketballSheet';
import { MoveDaySheet } from '../components/MoveDaySheet';
import { SlotSummaryRow } from '../components/SlotText';
import { DietSummaryCard } from '../components/DietSummaryCard';
import { Button, Card, ColorChip, Collapsible } from '../ui/primitives';

export const LOAD_LABEL: Record<LoadType, string> = { high: '高负荷', low: '低负荷', rest: '休息', taper: '赛前减量', game: '比赛' };

export function DayPage() {
  const params = useParams();
  const today = useToday();
  const date = params.date && isValidIsoDate(params.date) ? params.date : today;
  const data = useDayData(date, today);
  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <DayHeader date={date} today={today} data={data} />
      {data && <DayBody data={data} today={today} />}
    </main>
  );
}

function DayHeader({ date, today, data }: { date: string; today: string; data: DayData | undefined }) {
  const navigate = useNavigate();
  const eff = data?.eff;
  const day = data?.day;
  let line = '';
  if (eff) {
    const parts = [`W${eff.week}`, weekdayLabel(date)];
    if (day) parts.push(day.label, ...(day.kind === 'training' ? [LOAD_LABEL[day.loadType]] : []));
    else parts.push('已挪走');
    line = parts.join(' · ');
  }
  const budget = data?.jumps.budget ?? null;
  const done = data?.jumps.done ?? 0;
  return (
    <header className="pt-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {date === today ? '今天' : monthDayLabel(date)}
            <span className="ml-2 text-base font-medium text-slate-500">{date === today ? `${monthDayLabel(date)} ${weekdayLabel(date)}` : weekdayLabel(date)}</span>
          </h1>
          {line && (
            <p className="mt-0.5 text-sm font-medium text-slate-600" data-testid="day-line">
              {line}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          {date !== today && (
            <Button size="sm" variant="ghost" onClick={() => navigate('/')}>
              回今天
            </Button>
          )}
          <label className="relative flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-white ring-1 ring-slate-200">
            <span className="sr-only">切换日期</span>
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-slate-600" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
              <path d="M4 5h16v15H4zM4 9h16M8 3v4M16 3v4" />
            </svg>
            <input
              type="date"
              value={date}
              aria-label="切换日期"
              onChange={(e) => e.target.value && navigate(e.target.value === today ? '/' : `/day/${e.target.value}`)}
              className="absolute inset-0 opacity-0"
            />
          </label>
        </div>
      </div>
      {eff && (
        <div className="mt-3" data-testid="jump-budget">
          <div className="flex justify-between text-xs text-slate-500">
            <span>本周独立跳跃</span>
            <span className="tabular-nums">
              {done}
              {budget !== null ? ` / ${budget}` : ' 次（比赛周不设预算）'}
            </span>
          </div>
          {budget !== null && (
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={done} aria-label="本周跳跃预算">
              <div className={`h-full rounded-full ${done > budget ? 'bg-amber-500' : 'bg-accent'}`} style={{ width: `${Math.min(100, (done / budget) * 100)}%` }} />
            </div>
          )}
          {budget !== null && done > budget && <p className="mt-1 text-xs text-amber-700">本周已超出预算 {done - budget} 次，后面的独立跳跃可以少做一些。</p>}
        </div>
      )}
    </header>
  );
}

function DayBody({ data, today }: { data: DayData; today: string }) {
  const openBasketball = useBasketballSheet();
  if (data.pos.status === 'before') {
    return (
      <Card>
        <p className="text-lg font-semibold text-ink">计划 {shortDate(program.startDate)} 开始</p>
        <p className="mt-1 text-sm text-slate-500">{program.name}，共 {program.weeks.length} 周。</p>
      </Card>
    );
  }
  if (data.pos.status === 'after') return <PlanEnded />;

  return (
    <>
      {data.fullCourt && data.day?.kind === 'training' && data.plan?.banners.length ? (
        <div role="status" className="rounded-2xl bg-ball-soft p-4 text-sm text-ink" data-testid="fullcourt-banner">
          <p className="font-semibold">周五打了激烈全场</p>
          <p className="mt-0.5">{data.plan.banners.join(' ')}</p>
        </div>
      ) : null}
      <TrainingCard data={data} today={today} />
      <DietSummaryCard data={data} />
      <BasketballList data={data} onAdd={() => openBasketball({ date: data.date })} />
    </>
  );
}

function TrainingCard({ data, today }: { data: DayData; today: string }) {
  const navigate = useNavigate();
  const [moveOpen, setMoveOpen] = useState(false);
  const { eff, day, session, plan } = data;
  if (!eff) return null;
  const isFuture = data.date > today;
  const canMoveHere = !isFuture && !eff.movedIn && (!session || session.status === 'planned') && data.candidates.length > 0;
  const moveButton = canMoveHere ? (
    <Button block onClick={() => setMoveOpen(true)}>
      改练本周其他训练日
    </Button>
  ) : null;
  const moveSheet = <MoveDaySheet open={moveOpen} onClose={() => setMoveOpen(false)} targetDate={data.date} week={eff.week} candidates={data.candidates} />;

  if (session && session.status !== 'planned' && session.status !== 'in_progress') {
    return <SessionSummary session={session} data={data} />;
  }

  if (!day) {
    const to = eff.movedOut!;
    return (
      <Card>
        <p className="text-lg font-semibold text-ink" data-testid="day-status">
          已挪走
        </p>
        <p className="mt-1 text-sm text-slate-600">
          这天的 {program.days[to.dayId]!.label} 改到 {shortDate(to.toDate)} {weekdayLabel(to.toDate)} 练。
        </p>
        <div className="mt-3 space-y-2">
          <Button block onClick={() => navigate(`/day/${to.toDate}`)}>
            去 {shortDate(to.toDate)} 看看
          </Button>
          {moveButton}
        </div>
        {moveSheet}
      </Card>
    );
  }

  if (day.kind === 'rest') {
    return (
      <Card>
        <p className="text-lg font-semibold text-ink" data-testid="day-status">
          {data.date === today ? '今天休息' : '休息日'}
        </p>
        {day.notes.map((n) => (
          <p key={n} className="mt-1 text-sm text-slate-600">
            {n}
          </p>
        ))}
        {moveButton && <div className="mt-3">{moveButton}</div>}
        {moveSheet}
      </Card>
    );
  }

  if (day.kind === 'game') {
    return <GameCard data={data} />;
  }

  // 训练日
  const inProgress = session?.status === 'in_progress';
  const removedByBasketball = new Set(Object.entries(session?.slotStates ?? {}).filter(([, v]) => v.state === 'removed').map(([k]) => k));
  const slots: PlannedSlot[] = (plan?.slots ?? []).map((s) => (removedByBasketball.has(s.slotId) && !s.removed ? { ...s, removed: 'basketball' } : s));
  const plyoLeft = slots.filter((s) => s.exercise.type === 'plyo' && !s.removed);
  const showPlyoWarning = !!data.plyoWarning && (!session || session.status === 'planned') && (plyoLeft.length > 0 || removedByBasketball.size > 0);

  async function plannedSession() {
    return getOrCreatePlannedSession(data.date, eff!.week, eff!.dayId!);
  }
  async function toggle(id: string) {
    const s = await plannedSession();
    await updateSession(s.id, { toggles: { ...s.toggles, [id]: !s.toggles[id] } });
  }
  async function removePlyo(remove: boolean) {
    const s = await plannedSession();
    const states = { ...s.slotStates };
    for (const slot of slots.filter((x) => x.exercise.type === 'plyo')) {
      if (remove) states[slot.slotId] = { state: 'removed', reason: 'basketball', at: Date.now() };
      else if (states[slot.slotId]?.state === 'removed') delete states[slot.slotId];
    }
    await updateSession(s.id, { slotStates: states });
  }
  async function start() {
    const s = await startSession(data.date, eff!.week, eff!.dayId!);
    navigate(`/session/${s.id}`);
  }

  const relevantToggles = program.rules.toggles.filter((t) =>
    (plan?.slots ?? []).some(
      (s) =>
        (t.missingEquipment && program.exercises[s.original.exerciseId]?.requiresEquipment.includes(t.missingEquipment)) ||
        (t.missingPartner && program.exercises[s.original.exerciseId]?.requiresPartner) ||
        (t.dropPriority && s.priority === t.dropPriority),
    ),
  );

  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-ink">
            {day.label} · {day.title}
          </h2>
          <p className="text-sm text-slate-500">
            {day.durationMin && `预计 ${formatRange(day.durationMin)} 分钟`}
            {eff.movedIn && ` · 从 ${shortDate(eff.movedIn.fromDate)} ${weekdayLabel(eff.movedIn.fromDate)} 挪来`}
          </p>
        </div>
        {session?.readiness && <ColorChip color={session.readiness} />}
      </div>

      {showPlyoWarning && (
        <div className="rounded-xl bg-ball-soft p-3 text-sm text-ink" role="status">
          <p>前 24 小时打过篮球（RPE {data.plyoWarning!.rpe}）：{program.rules.basketball.plyoWarning.message}</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => removePlyo(removedByBasketball.size === 0)}>
            {removedByBasketball.size === 0 ? '删除今天的独立跳跃' : '恢复独立跳跃'}
          </Button>
        </div>
      )}

      {relevantToggles.length > 0 && !inProgress && (
        <div className="flex flex-wrap gap-2" aria-label="开关">
          {relevantToggles.map((t) => {
            const on = !!session?.toggles[t.id];
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(t.id)}
                className={`min-h-9 rounded-full px-3 text-sm ring-1 ${on ? 'bg-ink text-white ring-ink' : 'bg-white text-slate-600 ring-slate-200'}`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      {day.warmup && (
        <Collapsible title={`热身 ${formatRange(day.warmup.durationMin)} 分钟`}>
          {day.warmup.steps.length ? (
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
              {day.warmup.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-slate-500">按平时习惯热身 {formatRange(day.warmup.durationMin)} 分钟。</p>
          )}
        </Collapsible>
      )}

      <ul className="divide-y divide-slate-100" aria-label="今天的处方">
        {slots.map((s) => (
          <SlotSummaryRow key={s.slotId} slot={s} />
        ))}
      </ul>

      {day.notes.length > 0 && (
        <Collapsible title="当日要点">
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
            {day.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Collapsible>
      )}

      <div className="space-y-2 pt-1">
        {inProgress ? (
          <Button variant="primary" size="lg" block onClick={() => navigate(`/session/${session!.id}`)}>
            继续训练
          </Button>
        ) : isFuture ? (
          <p className="text-center text-sm text-slate-500">还没到这一天</p>
        ) : (
          <Button variant="primary" size="lg" block onClick={start} disabled={activeSlots(plan!).length === 0}>
            {data.date === today ? '开始训练' : '补记这天的训练'}
          </Button>
        )}
        {moveButton}
        {eff.movedIn && !inProgress && (
          <Button block variant="ghost" onClick={() => undoMove(eff.movedIn!.id)}>
            撤销挪动
          </Button>
        )}
      </div>
      {moveSheet}
    </Card>
  );
}

function SessionSummary({ session, data }: { session: Session; data: DayData }) {
  const navigate = useNavigate();
  const day = program.days[session.dayId]!;
  const bb = useLiveQuery(() => (session.basketballLogId ? db.basketballLogs.get(session.basketballLogId) : undefined), [session.basketballLogId]);
  const load = sessionLoad(session);
  const status = data.status ? DAY_STATUS_LABEL[data.status] : '';
  const typeLabel = (id: string) => program.rules.basketball.types.find((t) => t.id === id)?.label ?? id;
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink" data-testid="day-status">
          {session.status === 'rested' ? '今天休息' : `${day.label} · ${status}`}
        </h2>
        {session.readiness && <ColorChip color={session.readiness} />}
      </div>
      {session.status === 'rested' && <p className="text-sm text-slate-600">状态 RED，选择休息。记为休息日，不算未完成。</p>}
      {session.status === 'replaced_by_basketball' && (
        <p className="text-sm text-slate-600">
          {day.label} 已被篮球替换{bb ? `（${typeLabel(bb.type)} · ${bb.durationMin} 分钟 · RPE ${bb.rpe}）` : ''}。按计划不追加训练。
        </p>
      )}
      {(session.status === 'completed' || session.status === 'partial') && (
        <dl className="grid grid-cols-4 gap-2 text-center">
          {[
            ['时长', session.durationMin !== null ? `${session.durationMin}′` : '—'],
            ['sRPE', session.sessionRpe ?? '—'],
            ['负荷', load ?? '—'],
            ['腿酸', session.legSoreness ?? '—'],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-50 py-2">
              <dt className="text-xs text-slate-500">{k}</dt>
              <dd className="text-lg font-semibold tabular-nums text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {session.status !== 'replaced_by_basketball' && (
        <Button block onClick={() => navigate(`/session/${session.id}`)}>
          查看 / 编辑
        </Button>
      )}
    </Card>
  );
}

function GameCard({ data }: { data: DayData }) {
  const open = useBasketballSheet();
  const day = data.day!;
  const recorded = data.basketballOnDay.some((b) => b.type === 'game');
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold text-ink" data-testid="day-status">
        比赛日
      </h2>
      {day.warmup && (
        <div>
          <p className="text-sm font-medium text-slate-700">赛前热身 {formatRange(day.warmup.durationMin)} 分钟</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-slate-600">
            {day.warmup.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      <Button variant="ball" size="lg" block onClick={() => open({ date: data.date, type: 'game' })}>
        {recorded ? '再记一场' : '记录比赛'}
      </Button>
    </Card>
  );
}

function BasketballList({ data, onAdd }: { data: DayData; onAdd: () => void }) {
  const open = useBasketballSheet();
  const typeLabel = (id: string) => program.rules.basketball.types.find((t) => t.id === id)?.label ?? id;
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">篮球</h2>
        <Button size="sm" variant="ghost" onClick={onAdd}>
          + 记一笔
        </Button>
      </div>
      {data.basketballOnDay.length === 0 ? (
        <p className="text-sm text-slate-500">这天没有计划外篮球。</p>
      ) : (
        <ul className="mt-1 divide-y divide-slate-100">
          {data.basketballOnDay.map((b) => (
            <li key={b.id} className="flex items-center justify-between py-2 text-sm">
              <button type="button" className="min-h-11 text-left" onClick={() => open({ edit: b })}>
                <span className="font-medium">{typeLabel(b.type)}</span> · {b.durationMin} 分钟 · RPE {b.rpe}
                {b.intenseFullCourt && ' · 激烈全场'}
                <span className="ml-1 text-xs text-slate-500">负荷 {basketballLoad(b)}</span>
              </button>
              <Button size="sm" variant="ghost" aria-label="删除这条篮球记录" onClick={() => confirm('删除这条篮球记录？') && deleteBasketballLog(b.id)}>
                删除
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PlanEnded() {
  const stats = useLiveQuery(async () => {
    const [sessions, basketball, logs] = await Promise.all([db.sessions.toArray(), db.basketballLogs.toArray(), db.setLogs.toArray()]);
    const inPlan = sessions.filter((s) => s.date >= program.startDate && s.date <= program.endDate);
    return {
      completed: inPlan.filter((s) => s.status === 'completed').length,
      partial: inPlan.filter((s) => s.status === 'partial').length,
      minutes: inPlan.reduce((sum, s) => sum + (s.durationMin ?? 0), 0),
      load: inPlan.reduce((sum, s) => sum + (sessionLoad(s) ?? 0), 0) + basketball.filter((b) => b.date >= program.startDate && b.date <= program.endDate).reduce((sum, b) => sum + basketballLoad(b), 0),
      jumps: totalJumpContacts(logs.filter((l) => l.date >= program.startDate && l.date <= program.endDate), program.exercises),
      basketball: basketball.filter((b) => b.date >= program.startDate && b.date <= program.endDate).length,
    };
  });
  const trainingDays = program.weeks.reduce((sum, w) => sum + Object.values(program.schedules[w.schedule]!).filter((d) => program.days[d]!.kind === 'training').length, 0);
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold text-ink">计划已结束</h2>
      <p className="text-sm text-slate-500">
        {program.name} · {shortDate(program.startDate)}–{shortDate(program.endDate)} 的 {program.weeks.length} 周总结
      </p>
      {stats && (
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[
            ['完成训练', `${stats.completed}/${trainingDays}`],
            ['部分完成', stats.partial],
            ['训练分钟', stats.minutes],
            ['总负荷', stats.load],
            ['独立跳跃', stats.jumps],
            ['篮球次数', stats.basketball],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-slate-50 py-2">
              <dt className="text-xs text-slate-500">{k}</dt>
              <dd className="text-lg font-semibold tabular-nums text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <Link to="/settings#program" className="flex min-h-11 items-center justify-center rounded-xl bg-ink font-medium text-white">
        导入新计划
      </Link>
    </Card>
  );
}
