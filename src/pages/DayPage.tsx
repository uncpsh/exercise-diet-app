/** 「今天」页，也用于查看任意一天（/day/:date）——SPEC 4.1 */
import { useRef, useState, type RefObject } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { program } from '../data/program';
import { db, deleteBasketballLog, deleteSession, getOrCreatePlannedSession, startSession, undoMove, updateSession } from '../db';
import { copyText, useLongPress } from '../components/Gestures';
import { RollNum } from '../components/RollNum';
import { useToday } from '../hooks/useToday';
import { useDayData, type DayData } from '../hooks/useDayData';
import { isValidIsoDate, monthDayLabel, shortDate, weekdayLabel, type Weekday } from '../lib/date';
import { activeSlots, type PlannedSlot } from '../domain/adjust';
import { DAY_STATUS_LABEL } from '../domain/calendar';
import { basketballLoad, sessionLoad, totalJumpContacts } from '../domain/stats';
import { formatRange } from '../domain/format';
import type { LoadType } from '../schema/program';
import type { Session } from '../schema/userData';
import { useBasketballSheet } from '../components/BasketballSheet';
import { MoveDaySheet } from '../components/MoveDaySheet';
import { availablePresets, PresetImportSheet } from '../components/PresetImport';
import type { Preset } from '../data/presets';
import { SlotSummaryRow } from '../components/SlotText';
import { TodayGrid } from '../components/TodayCards';
import { HeroRings, TodayHeader } from '../components/TodayHero';
import { useHealth } from '../hooks/useHealth';
import { reducedMotion } from '../lib/motion';
import { Button, Card, ColorChip, Collapsible } from '../ui/primitives';

/** 今天页训练卡片先显示前几个动作，其余点「展开全部」，让下面的卡片网格一屏能看到 */
const PREVIEW_SLOTS = 4;
const WEEKDAY_NAME: Record<Weekday, string> = { mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' };

export const LOAD_LABEL: Record<LoadType, string> = { high: '高负荷', low: '低负荷', rest: '休息', taper: '赛前减量', game: '比赛' };

export function DayPage() {
  const params = useParams();
  const today = useToday();
  const date = params.date && isValidIsoDate(params.date) ? params.date : today;
  const data = useDayData(date, today);
  const health = useHealth(date);
  const trainingRef = useRef<HTMLDivElement>(null);
  return (
    <main className="relative space-y-4 px-4 pt-safe pb-4">
      <TodayHeader date={date} today={today} data={data} line={dayLine(data, date)} />
      {data && <HeroRings data={data} health={health} onTraining={() => trainingRef.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })} />}
      {data && <DayBody data={data} today={today} trainingRef={trainingRef} />}
    </main>
  );
}

/** 「W4 · 周三 · C 日 · 高负荷」 */
function dayLine(data: DayData | undefined, date: string): string {
  const eff = data?.eff;
  if (!eff) return '';
  const day = data.day;
  const parts = [`W${eff.week}`, weekdayLabel(date)];
  if (day) parts.push(day.label, ...(day.kind === 'training' ? [LOAD_LABEL[day.loadType]] : []));
  else parts.push('已挪走');
  return parts.join(' · ');
}

function DayBody({ data, today, trainingRef }: { data: DayData; today: string; trainingRef: RefObject<HTMLDivElement | null> }) {
  const openBasketball = useBasketballSheet();
  return (
    <>
      {data.pos.status === 'before' ? (
        <Card>
          <p className="text-lg font-semibold text-ink">计划 {shortDate(program.startDate)} 开始</p>
          <p className="mt-1 text-sm text-slate-500">
            {program.name}，共 {program.weeks.length} 周。
          </p>
        </Card>
      ) : data.pos.status === 'after' ? (
        <PlanEnded />
      ) : (
        <>
          {data.fullCourt && data.day?.kind === 'training' && data.plan?.banners.length ? (
            <div role="status" className="rise rounded-[22px] bg-ball-soft p-4 text-sm text-ink ring-1 ring-ball/30" data-testid="fullcourt-banner">
              <p className="font-semibold">{WEEKDAY_NAME[program.rules.basketball.intenseFullCourtNextDay.triggerWeekday]}打了激烈全场</p>
              <p className="mt-0.5">{data.plan.banners.join(' ')}</p>
            </div>
          ) : null}
          <div ref={trainingRef} className="scroll-mt-4">
            <TrainingCard data={data} today={today} />
          </div>
        </>
      )}
      <TodayGrid data={data} today={today} />
      {data.pos.status === 'in' && <BasketballList data={data} onAdd={() => openBasketball({ date: data.date })} />}
    </>
  );
}

function TrainingCard({ data, today }: { data: DayData; today: string }) {
  const navigate = useNavigate();
  const [moveOpen, setMoveOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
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
      <Card i={3}>
        <TrainingKicker />
        <p className="mt-1 text-[22px] font-bold text-ink" data-testid="day-status">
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
      <Card i={3}>
        <TrainingKicker />
        <p className="mt-1 text-[22px] font-bold text-ink" data-testid="day-status">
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
    <Card className="space-y-5 p-5" i={3}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <TrainingKicker />
          <h2 className="mt-1.5 text-[24px] leading-tight font-bold text-ink">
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
                className={`press min-h-9 rounded-full px-3.5 text-sm font-medium ring-1 ${on ? 'bg-ink text-white ring-ink' : 'bg-slate-100 text-slate-800 ring-slate-300'}`}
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
        {(showAll ? slots : slots.slice(0, PREVIEW_SLOTS)).map((s) => (
          <SlotSummaryRow key={s.slotId} slot={s} />
        ))}
      </ul>
      {slots.length > PREVIEW_SLOTS && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="min-h-11 w-full rounded-xl text-sm font-medium text-slate-600 active:bg-slate-50" aria-expanded={showAll}>
          {showAll ? '收起' : `展开全部 ${slots.length} 个动作`}
        </button>
      )}

      {day.notes.length > 0 && (
        <Collapsible title="当日要点">
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
            {day.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Collapsible>
      )}

      <div className="space-y-2 pt-2">
        {inProgress ? (
          <Button variant="primary" size="lg" block onClick={() => navigate(`/session/${session!.id}`)}>
            继续训练
          </Button>
        ) : isFuture ? (
          <p className="text-center text-sm text-slate-500">还没到这一天</p>
        ) : (
          <Button variant="primary" size="lg" block onClick={start} disabled={activeSlots(plan!).length === 0} className={data.date === today ? 'breathe' : ''}>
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

/** 训练卡片左上角的小标题 */
function TrainingKicker() {
  return (
    <p className="caps">
      今天的训练
    </p>
  );
}

function SessionSummary({ session, data }: { session: Session; data: DayData }) {
  const navigate = useNavigate();
  const day = program.days[session.dayId]!;
  const bb = useLiveQuery(() => (session.basketballLogId ? db.basketballLogs.get(session.basketballLogId) : undefined), [session.basketballLogId]);
  const load = sessionLoad(session);
  const status = data.status ? DAY_STATUS_LABEL[data.status] : '';
  const typeLabel = (id: string) => program.rules.basketball.types.find((t) => t.id === id)?.label ?? id;
  // 长按训练记录：编辑 / 复制 / 删除（都是原有功能：打开训练页、复制一段文字、删除这次训练）
  const longPress = useLongPress(() => [
    { label: '编辑', icon: 'edit', onSelect: () => navigate(`/session/${session.id}`) },
    {
      label: '复制',
      icon: 'copy',
      onSelect: () =>
        void copyText(
          [`${session.date} ${day.label} · ${day.title}`, session.status === 'rested' ? '休息' : status, session.durationMin !== null ? `${session.durationMin} 分钟` : null, session.sessionRpe !== null ? `sRPE ${session.sessionRpe}` : null, load !== null ? `负荷 ${load}` : null]
            .filter(Boolean)
            .join('，'),
        ),
    },
    {
      label: '删除',
      icon: 'trash',
      danger: true,
      onSelect: () => {
        if (confirm('删除这次训练记录（包括每组记录）？不能撤销。')) void deleteSession(session.id);
      },
    },
  ]);
  return (
    <Card className="press space-y-2" i={3} {...longPress}>
      <TrainingKicker />
      <div className="flex items-center justify-between">
        <h2 className="text-[22px] font-bold text-ink" data-testid="day-status">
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
          {(
            [
              ['时长', session.durationMin, '′'],
              ['sRPE', session.sessionRpe, ''],
              ['负荷', load, ''],
              ['腿酸', session.legSoreness, ''],
            ] as const
          ).map(([k, v, unit]) => (
            <div key={k} className="rounded-xl bg-slate-50 py-2">
              <dt className="text-xs text-slate-500">{k}</dt>
              <dd className="num text-2xl font-semibold text-ink">
                {v === null ? '—' : <RollNum k={`session:${session.id}:${k}`} value={v} format={(n) => `${Math.round(n)}${unit}`} />}
              </dd>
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
    <Card className="space-y-3" i={3}>
      <TrainingKicker />
      <h2 className="text-[22px] font-bold text-ink" data-testid="day-status">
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

/** 篮球记录：像活动列表一样，左边一枚彩色标签显示负荷 */
function BasketballList({ data, onAdd }: { data: DayData; onAdd: () => void }) {
  const open = useBasketballSheet();
  const typeLabel = (id: string) => program.rules.basketball.types.find((t) => t.id === id)?.label ?? id;
  return (
    <Card i={10}>
      <div className="flex items-center justify-between">
        <h2 className="caps">
          篮球
        </h2>
        <Button size="sm" variant="ghost" onClick={onAdd}>
          + 记一笔
        </Button>
      </div>
      {data.basketballOnDay.length === 0 ? (
        <p className="mt-1 text-sm text-slate-500">这天没有计划外篮球。</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {data.basketballOnDay.map((b) => (
            <li key={b.id} className="flex items-center gap-2 rounded-2xl bg-slate-50 p-2 ring-1 ring-hair/[0.04]">
              <button type="button" className="press flex min-h-11 flex-1 items-center gap-3 text-left" onClick={() => open({ edit: b })}>
                <span className="num flex h-11 min-w-16 items-center justify-center gap-1 rounded-xl bg-ball/15 px-2 text-xl font-semibold text-ball ring-1 ring-ball/25">
                  🏀 {basketballLoad(b)}
                </span>
                <span className="min-w-0">
                  <span className="block font-medium text-ink">
                    {typeLabel(b.type)}
                    {b.intenseFullCourt && <span className="ml-1.5 rounded-full bg-ball/15 px-1.5 py-0.5 text-[11px] text-ball">激烈全场</span>}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {b.durationMin} 分钟 · RPE {b.rpe} · 负荷 {basketballLoad(b)}
                  </span>
                </span>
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
  const presets = availablePresets();
  const [preset, setPreset] = useState<Preset | null>(null);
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
              <dd className="num text-2xl font-semibold text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {presets.map((p) => (
        <Button key={p.id} variant="primary" block onClick={() => setPreset(p)}>
          开始「{p.name}」
        </Button>
      ))}
      <Link to="/settings#program" className={`flex min-h-11 items-center justify-center rounded-xl font-medium ${presets.length ? 'text-slate-600' : 'bg-ink text-white'}`}>
        {presets.length ? '其他计划…' : '导入新计划'}
      </Link>
      <PresetImportSheet key={preset?.id ?? 'none'} preset={preset} onClose={() => setPreset(null)} />
    </Card>
  );
}
