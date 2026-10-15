/**
 * 计划数据的纯函数：取某周的日程、把按周覆盖合并进基础版处方。
 * 状态调整（YELLOW/RED）、开关替换等规则在阶段二实现，都以这里的结果为输入。
 */
import type { Day, Exercise, Prescription, PrescriptionPatch, Program, Slot, Week, WeekOverride } from '../schema/program';
import type { Weekday } from '../lib/date';

export interface ResolvedSlot {
  dayId: string;
  slotId: string;
  exerciseId: string;
  exercise: Exercise;
  /** 显示名：槽位名 > 动作库名 */
  name: string;
  priority: Slot['priority'];
  alternatives: string[];
  prescription: Prescription;
  /** 本周命中的覆盖；null 表示沿用基础版 */
  override: WeekOverride | null;
}

export function getWeek(program: Program, week: number): Week | undefined {
  return program.weeks.find((w) => w.week === week);
}

export function dayIdFor(program: Program, week: number, weekday: Weekday): string | undefined {
  const w = getWeek(program, week);
  return w ? program.schedules[w.schedule]?.[weekday] : undefined;
}

export function findOverride(program: Program, week: number, dayId: string, slotId: string): WeekOverride | null {
  return program.weekOverrides.find((o) => o.dayId === dayId && o.slotId === slotId && o.weeks.includes(week)) ?? null;
}

/** 补丁里出现的字段整体替换，未出现的沿用 */
export function applyPrescriptionPatch(base: Prescription, patch: PrescriptionPatch | undefined): Prescription {
  if (!patch) return base;
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) merged[key] = value;
  }
  return merged as Prescription;
}

/** 某周某训练日的全部槽位（含当周未启用的），已合并按周覆盖 */
export function resolveAllSlots(program: Program, week: number, dayId: string): (ResolvedSlot & { enabled: boolean })[] {
  const day: Day | undefined = program.days[dayId];
  if (!day) throw new Error(`未知训练日：${dayId}`);
  return day.slots.map((slot) => {
    const override = findOverride(program, week, dayId, slot.id);
    const exercise = program.exercises[slot.exerciseId];
    if (!exercise) throw new Error(`未知动作：${slot.exerciseId}`);
    return {
      dayId,
      slotId: slot.id,
      exerciseId: slot.exerciseId,
      exercise,
      name: override?.name ?? slot.name ?? exercise.name,
      priority: slot.priority,
      alternatives: slot.alternatives,
      prescription: applyPrescriptionPatch(slot.prescription, override?.prescription),
      override,
      enabled: override?.enabled ?? slot.enabled,
    };
  });
}

/** 某周某训练日实际要做的槽位（按计划顺序） */
export function resolveDay(program: Program, week: number, dayId: string): ResolvedSlot[] {
  return resolveAllSlots(program, week, dayId)
    .filter((s) => s.enabled)
    .map(({ enabled: _enabled, ...slot }) => slot);
}

/** 一个槽位按处方全部完成时计入的独立跳跃数 */
export function plannedJumpContacts(slot: Pick<ResolvedSlot, 'exercise' | 'prescription'>): number {
  const { exercise, prescription } = slot;
  if (exercise.jumpContacts === 0) return 0;
  const reps = prescription.reps?.max ?? 1;
  const sides = exercise.perSide ? 2 : 1;
  return prescription.sets * reps * sides * exercise.jumpContacts;
}

/** 某周按计划的独立跳跃总数（全部训练日求和） */
export function plannedWeeklyJumps(program: Program, week: number): number {
  const w = getWeek(program, week);
  if (!w) throw new Error(`未知周次：${week}`);
  const schedule = program.schedules[w.schedule];
  if (!schedule) throw new Error(`未知日程：${w.schedule}`);
  return Object.values(schedule).reduce(
    (sum, dayId) => sum + resolveDay(program, week, dayId).reduce((s, slot) => s + plannedJumpContacts(slot), 0),
    0,
  );
}
