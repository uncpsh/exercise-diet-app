/** 由记录实时计算的统计：跳跃、负荷、冲刺停止、篮球联动 */
import { addDays, weekdayOf, type IsoDate } from '../lib/date';
import type { Exercise, Program, Rules } from '../schema/program';
import type { BasketballLog, Session, SetLog } from '../schema/userData';

// ---------- 跳跃 ----------

/** 一条记录计入的独立跳跃数：plyo 完成的次数 × 每次跳跃数（分侧动作左右各一条，自然都计入） */
export function logJumpContacts(log: SetLog, exercise: Exercise | undefined): number {
  if (!log.completed || !exercise || exercise.type !== 'plyo') return 0;
  return (log.reps ?? 0) * exercise.jumpContacts;
}

export function totalJumpContacts(logs: readonly SetLog[], exercises: Program['exercises']): number {
  return logs.reduce((sum, l) => sum + logJumpContacts(l, exercises[l.exerciseId]), 0);
}

export function inWeek(date: IsoDate, weekStart: IsoDate): boolean {
  return date >= weekStart && date <= addDays(weekStart, 6);
}

// ---------- 负荷 ----------

export function sessionLoad(s: Pick<Session, 'durationMin' | 'sessionRpe'>): number | null {
  return s.durationMin !== null && s.sessionRpe !== null ? Math.round(s.durationMin * s.sessionRpe) : null;
}

export function basketballLoad(b: Pick<BasketballLog, 'durationMin' | 'rpe'>): number {
  return Math.round(b.durationMin * b.rpe);
}

export interface WeekLoad {
  week: number;
  weekStart: IsoDate;
  training: number;
  basketball: number;
}

export function weeklyLoads(program: Program, sessions: readonly Session[], basketball: readonly BasketballLog[]): WeekLoad[] {
  return program.weeks.map((w) => ({
    week: w.week,
    weekStart: w.startDate,
    training: sessions.filter((s) => inWeek(s.date, w.startDate)).reduce((sum, s) => sum + (sessionLoad(s) ?? 0), 0),
    basketball: basketball.filter((b) => inWeek(b.date, w.startDate)).reduce((sum, b) => sum + basketballLoad(b), 0),
  }));
}

// ---------- 冲刺停止提醒 ----------

/** 同一项目中连续 N 次比本节最快一次慢 X% 以上 */
export function shouldStopSprint(times: readonly number[], cfg: Rules['sprintStop']): boolean {
  if (times.length < cfg.consecutive + 1) return false;
  const best = Math.min(...times);
  return times.slice(-cfg.consecutive).every((t) => t > best * (1 + cfg.slowerThanBestPct / 100));
}

/** RSA：组内比本组最快下降超过 X% */
export function shouldStopRsaSet(times: readonly number[], cfg: Rules['rsaStop']): boolean {
  if (times.length < 2) return false;
  return times[times.length - 1]! > Math.min(...times) * (1 + cfg.dropPct / 100);
}

// ---------- 篮球联动 ----------

export function triggersReplaceDay(rule: Rules['basketball']['replaceTrainingDay'], log: Pick<BasketballLog, 'type' | 'rpe' | 'intenseFullCourt'>): boolean {
  return rule.types.includes(log.type) && (log.rpe >= rule.rpeAtLeast || (rule.orIntenseFullCourt && log.intenseFullCourt));
}

/** 这天是周六且前一天（周五）记了激烈全场 */
export function fullCourtDayBefore(program: Program, date: IsoDate, logs: readonly BasketballLog[]): BasketballLog | undefined {
  const rule = program.rules.basketball.intenseFullCourtNextDay;
  const prev = addDays(date, -1);
  if (weekdayOf(date) !== rule.targetWeekday || weekdayOf(prev) !== rule.triggerWeekday) return undefined;
  return logs.find((l) => l.date === prev && l.intenseFullCourt);
}

/** 前 24 小时内有 RPE ≥ 7 的篮球 → 提示可先删独立跳跃 */
export function plyoWarningLog(rule: Rules['basketball']['plyoWarning'], logs: readonly BasketballLog[], refTime: number): BasketballLog | undefined {
  return logs.find((l) => l.rpe >= rule.rpeAtLeast && l.endedAt <= refTime && refTime - l.endedAt <= rule.withinHours * 3_600_000);
}
