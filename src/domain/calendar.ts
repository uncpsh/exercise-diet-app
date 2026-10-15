/**
 * 日期 → 计划位置；手动挪训练日；日历上每天的状态。
 * 所有日期都是本地日历日字符串（见 lib/date.ts）。
 */
import { addDays, diffDays, WEEKDAYS, type IsoDate, type Weekday } from '../lib/date';
import type { Day, LoadType, Program } from '../schema/program';
import type { DayMove, Session, SessionStatus } from '../schema/userData';

export type PlanPosition =
  | { status: 'before' }
  | { status: 'after' }
  | { status: 'in'; week: number; weekday: Weekday; weekStart: IsoDate; scheduledDayId: string };

export function planPosition(program: Program, date: IsoDate): PlanPosition {
  const offset = diffDays(program.startDate, date);
  if (offset < 0) return { status: 'before' };
  if (date > program.endDate) return { status: 'after' };
  const week = program.weeks[Math.floor(offset / 7)];
  if (!week) return { status: 'after' };
  const weekday = WEEKDAYS[offset % 7]!;
  const scheduledDayId = program.schedules[week.schedule]![weekday];
  return { status: 'in', week: week.week, weekday, weekStart: week.startDate, scheduledDayId };
}

export function weekDates(weekStart: IsoDate): IsoDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export interface EffectiveDay {
  date: IsoDate;
  week: number;
  weekday: Weekday;
  weekStart: IsoDate;
  scheduledDayId: string;
  /** 这天实际要练的训练日；原训练日被挪走且没有挪来别的时为 null */
  dayId: string | null;
  /** 从别的日期挪到这天的记录 */
  movedIn: DayMove | null;
  /** 这天原本的训练日被挪去别的日期 */
  movedOut: DayMove | null;
}

export function effectiveDay(program: Program, date: IsoDate, moves: readonly DayMove[]): EffectiveDay | null {
  const pos = planPosition(program, date);
  if (pos.status !== 'in') return null;
  const movedIn = moves.find((m) => m.toDate === date) ?? null;
  const movedOut = moves.find((m) => m.fromDate === date) ?? null;
  const dayId = movedIn ? movedIn.dayId : movedOut ? null : pos.scheduledDayId;
  return { date, week: pos.week, weekday: pos.weekday, weekStart: pos.weekStart, scheduledDayId: pos.scheduledDayId, dayId, movedIn, movedOut };
}

/** 这些状态代表这一天的训练已经有结果，不能再被挪走 */
export const SETTLED_STATUSES: readonly SessionStatus[] = ['completed', 'partial', 'replaced_by_basketball', 'rested'];

export function isStarted(s: Session): boolean {
  return s.status !== 'planned';
}

/** 一天里起作用的那条 session（忽略还没开始的 planned 以外的重复记录时取最新） */
export function primarySession(sessions: readonly Session[], date: IsoDate): Session | undefined {
  return sessions
    .filter((s) => s.date === date)
    .sort((a, b) => Number(isStarted(b)) - Number(isStarted(a)) || b.createdAt - a.createdAt)[0];
}

export type DayStatus =
  | 'completed'
  | 'partial'
  | 'replaced'
  | 'rested'
  | 'in_progress'
  | 'unrecorded'
  | 'upcoming'
  | 'rest'
  | 'game'
  | 'moved_away';

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  completed: '完成',
  partial: '部分完成',
  replaced: '被篮球替换',
  rested: '休息',
  in_progress: '进行中',
  unrecorded: '未记录',
  upcoming: '',
  rest: '休息',
  game: '比赛',
  moved_away: '已挪走',
};

export function dayStatus(program: Program, eff: EffectiveDay, session: Session | undefined, today: IsoDate): DayStatus {
  if (session && isStarted(session)) {
    switch (session.status) {
      case 'completed':
        return 'completed';
      case 'partial':
        return 'partial';
      case 'replaced_by_basketball':
        return 'replaced';
      case 'rested':
        return 'rested';
      default:
        return 'in_progress';
    }
  }
  if (eff.dayId === null) return 'moved_away';
  const day = program.days[eff.dayId]!;
  if (day.kind === 'rest') return 'rest';
  if (day.kind === 'game') return 'game';
  return eff.date < today ? 'unrecorded' : 'upcoming';
}

export function loadTypeOf(program: Program, eff: EffectiveDay | null): LoadType | null {
  if (!eff || eff.dayId === null) return eff ? 'rest' : null;
  return program.days[eff.dayId]!.loadType;
}

// ---------------- 挪训练日 ----------------

export interface MoveCandidate {
  fromDate: IsoDate;
  dayId: string;
  day: Day;
  /** 不能选的原因；null 表示可选 */
  disabledReason: string | null;
  /** 挪过来会造成连续两天高负荷 */
  consecutiveHigh: boolean;
}

/** 把 move 应用到 moves 上：如果源日期本身是挪来的，就改那条记录的去向，而不是串成两条 */
export function applyMove(moves: readonly DayMove[], move: DayMove): DayMove[] {
  const chained = moves.find((m) => m.toDate === move.fromDate && m.dayId === move.dayId);
  if (chained) return moves.map((m) => (m === chained ? { ...m, toDate: move.toDate } : m));
  return [...moves, move];
}

function causesConsecutiveHigh(program: Program, targetDate: IsoDate, dayId: string, moves: readonly DayMove[]): boolean {
  if (program.days[dayId]!.loadType !== 'high') return false;
  return [-1, 1].some((delta) => loadTypeOf(program, effectiveDay(program, addDays(targetDate, delta), moves)) === 'high');
}

/** 「改练本周其他训练日」的候选：同一周、别的日期上还没做的训练日 */
export function moveCandidates(
  program: Program,
  targetDate: IsoDate,
  moves: readonly DayMove[],
  weekSessions: readonly Session[],
): MoveCandidate[] {
  const target = effectiveDay(program, targetDate, moves);
  if (!target) return [];
  const result: MoveCandidate[] = [];
  for (const date of weekDates(target.weekStart)) {
    if (date === targetDate) continue;
    const eff = effectiveDay(program, date, moves)!;
    if (eff.dayId === null) continue;
    const day = program.days[eff.dayId]!;
    if (day.kind !== 'training') continue;
    const session = primarySession(weekSessions, date);
    let disabledReason: string | null = null;
    if (session && SETTLED_STATUSES.includes(session.status)) disabledReason = '已完成';
    else if (session?.status === 'in_progress') disabledReason = '进行中';
    const moveId = `preview-${date}`;
    const preview = applyMove(moves, { id: moveId, programId: program.id, week: eff.week, dayId: eff.dayId, fromDate: date, toDate: targetDate, createdAt: 0 });
    result.push({ fromDate: date, dayId: eff.dayId, day, disabledReason, consecutiveHigh: causesConsecutiveHigh(program, targetDate, eff.dayId, preview) });
  }
  return result;
}
