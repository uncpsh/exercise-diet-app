/**
 * 训练进行中的进度：每个槽位拆成要点「完成」的单元（组 / 侧 / RSA 的每一次），
 * 以及训练中途改颜色时「已完成的不动、没做的改写」。
 */
import type { ReadinessColor } from '../schema/program';
import type { Session, SetLog, Side } from '../schema/userData';
import type { PlannedSlot, SessionPlan } from './adjust';

export interface Unit {
  setIndex: number;
  side: Side;
  /** 第几组（从 0 开始），RSA 时多个单元同属一组 */
  group: number;
  label: string;
  /** 完成这个单元后自动开始的休息（秒）；null 表示不自动计时 */
  restAfterSec: number | null;
}

/** RSA 这类「组 × 次 × 距离」的冲刺按每一次记录，方便计时和组内休息 */
function isPerRep(slot: PlannedSlot): boolean {
  return slot.exercise.type === 'sprint' && !!slot.prescription.reps && slot.prescription.reps.max > 1;
}

export function slotUnits(slot: PlannedSlot): Unit[] {
  const rx = slot.prescription;
  const rest = rx.restSec?.min ?? null;
  const units: Unit[] = [];
  if (isPerRep(slot)) {
    const reps = rx.reps!.max;
    const repRest = rx.repRestSec?.min ?? rest;
    for (let g = 0; g < rx.sets; g++) {
      for (let r = 0; r < reps; r++) {
        units.push({ setIndex: g * reps + r, side: 'none', group: g, label: `第 ${g + 1} 组 第 ${r + 1} 次`, restAfterSec: r < reps - 1 ? repRest : rest });
      }
    }
    return units;
  }
  for (let g = 0; g < rx.sets; g++) {
    const setLabel = rx.sets > 1 ? `第 ${g + 1} 组` : '';
    if (slot.exercise.perSide) {
      // 单侧力量两侧完成后再休息；其余分侧动作每侧之后都休息
      const strength = slot.exercise.type === 'strength';
      units.push({ setIndex: g, side: 'L', group: g, label: [setLabel, '左'].filter(Boolean).join(' · '), restAfterSec: strength ? null : rest });
      units.push({ setIndex: g, side: 'R', group: g, label: [setLabel, '右'].filter(Boolean).join(' · '), restAfterSec: rest });
    } else {
      units.push({ setIndex: g, side: 'none', group: g, label: setLabel || '完成', restAfterSec: rest });
    }
  }
  return units;
}

export function unitKey(setIndex: number, side: Side): string {
  return `${setIndex}|${side}`;
}

export function logsBySlot(logs: readonly SetLog[]): Map<string, SetLog[]> {
  const map = new Map<string, SetLog[]>();
  for (const l of logs) map.set(l.slotId, [...(map.get(l.slotId) ?? []), l]);
  return map;
}

export type SlotProgress = 'todo' | 'partial' | 'done' | 'skipped' | 'ended_early' | 'removed';

export function slotProgress(slot: PlannedSlot, logs: readonly SetLog[], state: Session['slotStates'][string] | undefined): SlotProgress {
  if (state) return state.state;
  const done = new Set(logs.filter((l) => l.completed).map((l) => unitKey(l.setIndex, l.side)));
  const units = slotUnits(slot);
  const count = units.filter((u) => done.has(unitKey(u.setIndex, u.side))).length;
  if (slot.removed) return count > 0 ? 'done' : 'removed';
  if (count === 0) return 'todo';
  return count >= units.length ? 'done' : 'partial';
}

export function isFinished(p: SlotProgress): boolean {
  return p !== 'todo' && p !== 'partial';
}

export interface DisplaySlot {
  slot: PlannedSlot;
  logs: SetLog[];
  progress: SlotProgress;
}

/**
 * 训练中改颜色：已经做完的槽位按它当时的颜色显示（记录不动），其余按当前颜色改写。
 * 改成 RED 时，没做完的全部停止，接上 RED 的选项。
 */
export function resolveDisplaySlots(
  plansByColor: Record<ReadinessColor, SessionPlan>,
  current: ReadinessColor,
  logs: readonly SetLog[],
  slotStates: Session['slotStates'],
): { slots: DisplaySlot[]; plan: SessionPlan } {
  const bySlot = logsBySlot(logs);
  const plan = plansByColor[current];
  const nonRed = plansByColor[current === 'RED' ? 'GREEN' : current];
  const out: DisplaySlot[] = [];

  for (const s of nonRed.slots) {
    const slotLogs = bySlot.get(s.slotId) ?? [];
    const lastColor = slotLogs.length ? slotLogs[slotLogs.length - 1]!.readiness : null;
    // 有记录的槽位：先看在它最后记录时的颜色下是否已经做完
    if (lastColor && lastColor !== current) {
      const then = plansByColor[lastColor].slots.find((x) => x.slotId === s.slotId);
      if (then) {
        const p = slotProgress(then, slotLogs, slotStates[s.slotId]);
        if (isFinished(p)) {
          out.push({ slot: then, logs: slotLogs, progress: p });
          continue;
        }
      }
    }
    if (current === 'RED') {
      // 一节课直接是 RED 时不列出原计划；中途改 RED 时只保留已经动过的项目
      if (slotLogs.length === 0 && !slotStates[s.slotId]) continue;
      const stopped: PlannedSlot = { ...s, removed: 'red' };
      out.push({ slot: stopped, logs: slotLogs, progress: slotProgress(stopped, slotLogs, slotStates[s.slotId]) });
      continue;
    }
    out.push({ slot: s, logs: slotLogs, progress: slotProgress(s, slotLogs, slotStates[s.slotId]) });
  }
  if (current === 'RED') {
    for (const s of plan.slots) {
      const slotLogs = bySlot.get(s.slotId) ?? [];
      out.push({ slot: s, logs: slotLogs, progress: slotProgress(s, slotLogs, slotStates[s.slotId]) });
    }
  }
  return { slots: out, plan };
}

/** 结束训练时：所有槽位都有结果（做完 / 跳过 / 提前结束 / 被删）记为完成，否则部分完成 */
export function finishStatus(slots: readonly DisplaySlot[]): 'completed' | 'partial' {
  return slots.every((s) => isFinished(s.progress)) ? 'completed' : 'partial';
}

/** 默认展开的槽位：第一个还没做完的 */
export function firstOpenSlot(slots: readonly DisplaySlot[]): string | null {
  return slots.find((s) => !isFinished(s.progress))?.slot.slotId ?? null;
}

/**
 * 今天页「训练」圆环：处方里一共多少个要点「完成」的单元，已经有结果的有几个
 * （做完的组、跳过 / 提前结束的整项都算有结果；被删掉又没做过的项目不计）。
 */
export function planCompletion(plan: SessionPlan, logs: readonly SetLog[], slotStates: Session['slotStates']): { done: number; total: number } {
  const bySlot = logsBySlot(logs);
  let done = 0;
  let total = 0;
  for (const slot of plan.slots) {
    const slotLogs = bySlot.get(slot.slotId) ?? [];
    if (slot.removed && slotLogs.length === 0) continue;
    const units = slotUnits(slot);
    const finished = new Set(slotLogs.filter((l) => l.completed).map((l) => unitKey(l.setIndex, l.side)));
    total += units.length;
    done += slotStates[slot.slotId] ? units.length : units.filter((u) => finished.has(unitKey(u.setIndex, u.side))).length;
  }
  return { done, total };
}
