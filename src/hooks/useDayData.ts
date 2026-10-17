/** 某一天的全部训练相关数据（今天页、日历详情、篮球联动都用它） */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { program } from '../data/program';
import { addDays, localTimestamp, type IsoDate } from '../lib/date';
import { buildSessionPlan, type SessionPlan } from '../domain/adjust';
import {
  dayStatus,
  effectiveDay,
  moveCandidates,
  planPosition,
  primarySession,
  type DayStatus,
  type EffectiveDay,
  type MoveCandidate,
  type PlanPosition,
} from '../domain/calendar';
import { fullCourtDayBefore, plyoWarningLog, totalJumpContacts } from '../domain/stats';
import type { Day } from '../schema/program';
import type { BasketballLog, DayMove, Session, SetLog } from '../schema/userData';

export interface DayData {
  date: IsoDate;
  pos: PlanPosition;
  eff: EffectiveDay | null;
  day: Day | null;
  session: Session | undefined;
  weekSessions: Session[];
  moves: DayMove[];
  basketballOnDay: BasketballLog[];
  fullCourt: BasketballLog | undefined;
  plyoWarning: BasketballLog | undefined;
  plan: SessionPlan | null;
  jumps: { done: number; budget: number | null };
  /** 这天这节训练的逐组记录 */
  sessionLogs: SetLog[];
  status: DayStatus | null;
  candidates: MoveCandidate[];
}

export function useDayData(date: IsoDate, today: IsoDate): DayData | undefined {
  const pos = useMemo(() => planPosition(program, date), [date]);
  const weekStart = pos.status === 'in' ? pos.weekStart : null;

  const raw = useLiveQuery(async () => {
    const [moves, sessions, basketball, weekLogs] = await Promise.all([
      db.dayMoves.toArray(),
      weekStart ? db.sessions.where('date').between(weekStart, addDays(weekStart, 6), true, true).toArray() : db.sessions.where('date').equals(date).toArray(),
      db.basketballLogs.where('date').between(addDays(date, -1), date, true, true).toArray(),
      weekStart ? db.setLogs.where('date').between(weekStart, addDays(weekStart, 6), true, true).toArray() : Promise.resolve([]),
    ]);
    // 导入新计划后，旧计划的训练记录不参与当前计划的日历
    return { moves: moves.filter((m) => m.programId === program.id), sessions: sessions.filter((s) => s.programId === program.id), basketball, weekLogs };
  }, [date, weekStart]);

  return useMemo(() => {
    if (!raw) return undefined;
    const eff = effectiveDay(program, date, raw.moves);
    const day = eff?.dayId ? program.days[eff.dayId]! : null;
    const session = primarySession(raw.sessions, date);
    const fullCourt = fullCourtDayBefore(program, date, raw.basketball);
    const refTime = date === today ? Date.now() : (session?.startedAt ?? localTimestamp(date, 18));
    const plyoWarning = plyoWarningLog(program.rules.basketball.plyoWarning, raw.basketball, refTime);
    const plan =
      eff && day && day.kind === 'training'
        ? buildSessionPlan({
            program,
            week: eff.week,
            dayId: eff.dayId!,
            color: session?.readiness ?? null,
            toggles: session?.toggles,
            slotChoices: session?.slotChoices,
            redOptionId: session?.redOptionId,
            fullCourtYesterday: !!fullCourt,
          })
        : null;
    const budget = eff ? (program.rules.jumpBudget.byWeek[String(eff.week)] ?? null) : null;
    return {
      date,
      pos,
      eff,
      day,
      session,
      weekSessions: raw.sessions,
      moves: raw.moves,
      basketballOnDay: raw.basketball.filter((b) => b.date === date),
      fullCourt,
      plyoWarning,
      plan,
      jumps: { done: totalJumpContacts(raw.weekLogs, program.exercises), budget },
      sessionLogs: session ? raw.weekLogs.filter((l) => l.sessionId === session.id) : [],
      status: eff ? dayStatus(program, eff, session, today) : null,
      candidates: eff ? moveCandidates(program, date, raw.moves, raw.sessions) : [],
    };
  }, [raw, date, today, pos]);
}
