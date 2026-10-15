/** 单元测试用的小工厂 */
import type { BasketballLog, DayMove, Session, SetLog } from '../schema/userData';

let n = 0;
const id = () => `t${++n}`;

export function makeSession(p: Partial<Session> & Pick<Session, 'date' | 'week' | 'dayId'>): Session {
  return {
    id: id(),
    programId: 'bball-2026-fall',
    readiness: 'GREEN',
    readinessLogId: null,
    redOptionId: null,
    toggles: {},
    slotChoices: {},
    colorChanges: [],
    slotStates: {},
    stage: 'done',
    cursor: null,
    restTimer: null,
    startedAt: 0,
    endedAt: 0,
    durationMin: 60,
    sessionRpe: 6,
    legSoreness: 2,
    status: 'completed',
    basketballLogId: null,
    createdAt: 0,
    updatedAt: 0,
    ...p,
  };
}

export function makeLog(p: Partial<SetLog> & Pick<SetLog, 'slotId' | 'exerciseId' | 'setIndex'>): SetLog {
  return {
    id: id(),
    sessionId: 's',
    date: '2026-09-21',
    side: 'none',
    weightKg: null,
    reps: null,
    durationSec: null,
    sprintTimeSec: null,
    rpe: null,
    completed: true,
    readiness: 'GREEN',
    targetSets: null,
    targetReps: null,
    loggedAt: 0,
    ...p,
  };
}

/** 一次力量训练的全部组：weights / reps 每组一个，最后一组带 RPE */
export function strengthLogs(o: {
  sessionId: string;
  date: string;
  slotId: string;
  exerciseId: string;
  weightKg: number;
  reps: number[];
  lastRpe: number | null;
  targetSets?: number;
  targetReps: [number, number];
  readiness?: SetLog['readiness'];
  sides?: SetLog['side'][];
}): SetLog[] {
  const sides = o.sides ?? ['none'];
  return o.reps.flatMap((reps, i) =>
    sides.map((side, j) =>
      makeLog({
        sessionId: o.sessionId,
        date: o.date,
        slotId: o.slotId,
        exerciseId: o.exerciseId,
        setIndex: i,
        side,
        weightKg: o.weightKg,
        reps,
        rpe: i === o.reps.length - 1 && j === sides.length - 1 ? o.lastRpe : null,
        targetSets: o.targetSets ?? o.reps.length,
        targetReps: { min: o.targetReps[0], max: o.targetReps[1] },
        readiness: o.readiness ?? 'GREEN',
        loggedAt: i * 10 + j,
      }),
    ),
  );
}

export function makeBasketball(p: Partial<BasketballLog> & Pick<BasketballLog, 'date'>): BasketballLog {
  return { id: id(), type: 'pickup', durationMin: 90, rpe: 8, intenseFullCourt: false, endedAt: 0, note: null, createdAt: 0, updatedAt: 0, ...p };
}

export function makeMove(p: Pick<DayMove, 'fromDate' | 'toDate' | 'dayId' | 'week'>): DayMove {
  return { id: id(), programId: 'bball-2026-fall', createdAt: 0, ...p };
}
