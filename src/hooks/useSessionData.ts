/** 训练页的数据：session、本次记录、按颜色生成的处方、每个力量动作的历史 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { program } from '../data/program';
import { addDays } from '../lib/date';
import { buildSessionPlan, type SessionPlan } from '../domain/adjust';
import { fullCourtDayBefore, plyoWarningLog } from '../domain/stats';
import { resolveDisplaySlots, type DisplaySlot } from '../domain/sessionProgress';
import type { HistoryEntry } from '../domain/progression';
import type { ReadinessColor } from '../schema/program';
import type { BasketballLog, ReadinessLog, Session, SetLog, Settings } from '../schema/userData';

export interface SessionData {
  session: Session;
  logs: SetLog[];
  readinessLog: ReadinessLog | undefined;
  settings: Settings | undefined;
  color: ReadinessColor;
  plan: SessionPlan;
  slots: DisplaySlot[];
  fullCourt: BasketballLog | undefined;
  plyoWarning: BasketballLog | undefined;
  /** exerciseId → 之前各次训练（不含这次、不晚于这次日期） */
  history: Map<string, HistoryEntry[]>;
}

const STRENGTH_IDS = Object.entries(program.exercises)
  .filter(([, e]) => e.type === 'strength')
  .map(([id]) => id);

export function useSessionData(id: string | undefined): SessionData | null | undefined {
  const raw = useLiveQuery(async () => {
    if (!id) return null;
    const session = await db.sessions.get(id);
    if (!session) return null;
    const [logs, readinessLog, settings, basketball, strengthLogs, sessions] = await Promise.all([
      db.setLogs.where('sessionId').equals(id).toArray(),
      session.readinessLogId ? db.readinessLogs.get(session.readinessLogId) : Promise.resolve(undefined),
      db.settings.get('singleton'),
      db.basketballLogs.where('date').between(addDays(session.date, -1), session.date, true, true).toArray(),
      db.setLogs.where('exerciseId').anyOf(STRENGTH_IDS).toArray(),
      db.sessions.toArray(),
    ]);
    return { session, logs, readinessLog, settings, basketball, strengthLogs, sessions };
  }, [id]);

  return useMemo(() => {
    if (raw === undefined) return undefined;
    if (raw === null) return null;
    const { session } = raw;
    const fullCourt = fullCourtDayBefore(program, session.date, raw.basketball);
    const ctx = {
      program,
      week: session.week,
      dayId: session.dayId,
      toggles: session.toggles,
      slotChoices: session.slotChoices,
      redOptionId: session.redOptionId,
      fullCourtYesterday: !!fullCourt,
    };
    const plansByColor = {
      GREEN: buildSessionPlan({ ...ctx, color: 'GREEN' }),
      YELLOW: buildSessionPlan({ ...ctx, color: 'YELLOW' }),
      RED: buildSessionPlan({ ...ctx, color: 'RED' }),
    };
    const color = session.readiness ?? 'GREEN';
    const logs = [...raw.logs].sort((a, b) => a.loggedAt - b.loggedAt);
    const { slots, plan } = resolveDisplaySlots(plansByColor, color, logs, session.slotStates);

    const sessionsById = new Map(raw.sessions.map((s) => [s.id, s]));
    const history = new Map<string, HistoryEntry[]>();
    const grouped = new Map<string, SetLog[]>();
    for (const l of raw.strengthLogs) {
      if (l.sessionId === session.id) continue;
      const key = `${l.exerciseId}|${l.sessionId}`;
      grouped.set(key, [...(grouped.get(key) ?? []), l]);
    }
    for (const [key, list] of grouped) {
      const [exerciseId, sessionId] = key.split('|') as [string, string];
      const s = sessionsById.get(sessionId);
      const date = s?.date ?? list[0]!.date;
      if (date > session.date) continue;
      history.set(exerciseId, [...(history.get(exerciseId) ?? []), { sessionId, date, startedAt: s?.startedAt ?? null, logs: list }]);
    }

    const refTime = session.startedAt ?? Date.now();
    return {
      session,
      logs,
      readinessLog: raw.readinessLog,
      settings: raw.settings,
      color,
      plan,
      slots,
      fullCourt,
      plyoWarning: plyoWarningLog(program.rules.basketball.plyoWarning, raw.basketball, refTime),
      history,
    };
  }, [raw]);
}
