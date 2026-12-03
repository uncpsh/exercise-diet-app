/**
 * 当天处方生成：基础版 → 按周覆盖 → 二选一 → 周五全场后的周六 → 开关替换 → 时间不够 → 状态颜色 → 少一组。
 * 输出里同时保留「原处方」（按周覆盖后、调整前），界面用它画删除线。
 */
import type { Exercise, Prescription, Program, ReadinessColor, Rules, Slot } from '../schema/program';
import { resolveDay } from './program';

/** basketball 不由处方生成产生，是今天页「篮球跳跃多，一键删除」写进 slotStates 的 */
export type RemovedReason = 'timeShort' | 'yellow' | 'fullCourt' | 'red' | 'basketball';

/** 被删掉的原因。fullCourt 里的「周五」按计划规则里打球的那天替换，用 removedLabel() 取 */
export const REMOVED_LABEL: Record<RemovedReason, string> = {
  timeShort: '时间不够，已删',
  yellow: 'YELLOW 取消',
  fullCourt: '周五全场后取消',
  red: 'RED 停止',
  basketball: '篮球跳跃多，已删',
};

export interface PlannedSlot {
  slotId: string;
  exerciseId: string;
  exercise: Exercise;
  name: string;
  priority: Slot['priority'];
  /** 可二选一的动作（含当前这个） */
  options: string[];
  /** 调整前（按周覆盖后）的样子 */
  original: { exerciseId: string; name: string; prescription: Prescription };
  prescription: Prescription;
  removed: RemovedReason | null;
  substitution: { toggleId: string; note: string | undefined } | null;
  /** 状态颜色或「少一组」改写了处方 */
  adjusted: boolean;
  /** 规则加进来的槽位（周六恢复内容、RED 轻骑） */
  extra: boolean;
}

export interface PlanContext {
  program: Program;
  week: number;
  dayId: string;
  /** null = 还没做状态检查，按 GREEN 显示 */
  color: ReadinessColor | null;
  toggles?: Record<string, boolean>;
  slotChoices?: Record<string, { exerciseId?: string; dropSet?: boolean }>;
  redOptionId?: string | null;
  /** 昨天（周五）打了激烈全场 */
  fullCourtYesterday?: boolean;
}

export interface SessionPlan {
  /** normal：照 slots 练；redChoice：等我选轻骑或休息；redRest：选了休息 */
  mode: 'normal' | 'redChoice' | 'redRest';
  slots: PlannedSlot[];
  /** 需要在页面上说明的原因 */
  banners: string[];
}

function sameRx(a: Prescription, b: Prescription): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function fromSlot(program: Program, slot: Slot, extra: boolean): PlannedSlot {
  const exercise = program.exercises[slot.exerciseId]!;
  const name = slot.name ?? exercise.name;
  return {
    slotId: slot.id,
    exerciseId: slot.exerciseId,
    exercise,
    name,
    priority: slot.priority,
    options: [slot.exerciseId, ...slot.alternatives],
    original: { exerciseId: slot.exerciseId, name, prescription: slot.prescription },
    prescription: slot.prescription,
    removed: null,
    substitution: null,
    adjusted: false,
    extra,
  };
}

/** 在 [min, max]% 的减量范围里，挑最接近 target% 的剩余数量；没有合适的返回 null */
function pickReduced(n: number, cfg: Rules['adjustments']['yellow']['volume']): number | null {
  let best: number | null = null;
  let bestDiff = Infinity;
  for (let k = n - 1; k >= 1; k--) {
    const pct = (1 - k / n) * 100;
    if (pct < cfg.minReducePct - 1e-9 || pct > cfg.maxReducePct + 1e-9) continue;
    const diff = Math.abs(pct - cfg.targetReducePct);
    if (diff < bestDiff - 1e-9) {
      best = k;
      bestDiff = diff;
    }
  }
  return best;
}

/** YELLOW：跳跃 / 冲刺 / COD 总量减约 40%（30–50%），优先减组，至少保留 1 组 */
export function reduceVolume(rx: Prescription, cfg: Rules['adjustments']['yellow']['volume']): Prescription {
  const sets = pickReduced(rx.sets, cfg);
  if (sets !== null && sets >= cfg.minSets) return { ...rx, sets };
  if (rx.reps && rx.reps.max > 1) {
    const reps = pickReduced(rx.reps.max, cfg);
    if (reps !== null) return { ...rx, reps: { min: Math.min(rx.reps.min, reps), max: reps } };
  }
  if (rx.sets > cfg.minSets) return { ...rx, sets: Math.max(cfg.minSets, Math.round(rx.sets * (1 - cfg.targetReducePct / 100))) };
  return rx;
}

/** YELLOW：力量组数 × 2/3 四舍五入，至少 1 组；RPE 上限 7 */
export function reduceStrength(rx: Prescription, cfg: Rules['adjustments']['yellow']['strength']): Prescription {
  const sets = Math.max(cfg.minSets, Math.round(rx.sets * cfg.setsFactor));
  const rpe = rx.intensity?.rpe;
  const intensity =
    rpe && rpe.max > cfg.rpeCap ? { ...rx.intensity, rpe: { min: Math.min(rpe.min, cfg.rpeCap), max: cfg.rpeCap } } : rx.intensity;
  return { ...rx, sets, ...(intensity ? { intensity } : {}) };
}

export function buildSessionPlan(ctx: PlanContext): SessionPlan {
  const { program } = ctx;
  const rules = program.rules;
  const banners: string[] = [];
  const day = program.days[ctx.dayId]!;
  const baseSlots = resolveDay(program, ctx.week, ctx.dayId).map((r) => {
    const slot = day.slots.find((s) => s.id === r.slotId)!;
    return fromSlot(program, { ...slot, name: r.name, prescription: r.prescription }, false);
  });

  // 二选一：选择本身就是「原处方」的一部分，不画删除线
  let slots = baseSlots.map((s) => {
    const chosen = ctx.slotChoices?.[s.slotId]?.exerciseId;
    if (!chosen || chosen === s.exerciseId || !s.options.includes(chosen)) return s;
    const exercise = program.exercises[chosen]!;
    return { ...s, exerciseId: chosen, exercise, name: exercise.name, original: { ...s.original, exerciseId: chosen, name: exercise.name } };
  });

  // RED：整节课换成选项
  if (ctx.color === 'RED') {
    banners.push(rules.adjustments.red.note);
    const option = rules.adjustments.red.options.find((o) => o.id === ctx.redOptionId);
    if (!option) return { mode: 'redChoice', slots: [], banners };
    if (option.slots.length === 0) return { mode: 'redRest', slots: [], banners };
    return { mode: 'normal', slots: option.slots.map((s) => fromSlot(program, s, true)), banners };
  }

  // 周五激烈全场 → 周六取消 RSA 与对抗，加恢复内容
  const fullCourt = rules.basketball.intenseFullCourtNextDay;
  if (ctx.fullCourtYesterday) {
    const affected = slots.some((s) => s.exercise.tags.some((t) => fullCourt.cancelTags.includes(t)));
    if (affected) {
      banners.push(fullCourt.message);
      slots = slots.map((s) => (s.exercise.tags.some((t) => fullCourt.cancelTags.includes(t)) ? { ...s, removed: 'fullCourt' } : s));
      slots.push(...fullCourt.replacementSlots.map((s) => fromSlot(program, s, true)));
    }
  }

  // 开关：器械 / 同伴替换，时间不够删辅助动作
  for (const toggle of rules.toggles) {
    if (!ctx.toggles?.[toggle.id]) continue;
    slots = slots.map((s) => {
      const sub = rules.substitutions.find((x) => x.toggle === toggle.id && x.exerciseId === s.exerciseId);
      if (sub) {
        const exercise = program.exercises[sub.replaceWith]!;
        const prescription: Prescription = { ...s.prescription };
        for (const [k, v] of Object.entries(sub.prescription)) if (v !== undefined) (prescription as Record<string, unknown>)[k] = v;
        return { ...s, exerciseId: sub.replaceWith, exercise, name: sub.name ?? exercise.name, prescription, substitution: { toggleId: toggle.id, note: sub.note } };
      }
      if (toggle.dropPriority && s.priority === toggle.dropPriority && !s.removed) return { ...s, removed: 'timeShort' as const };
      return s;
    });
  }

  // YELLOW
  if (ctx.color === 'YELLOW') {
    const y = rules.adjustments.yellow;
    slots = slots.map((s) => {
      if (s.removed) return s;
      if (s.exercise.tags.some((t) => y.cancelTags.includes(t))) return { ...s, removed: 'yellow' as const };
      let prescription = s.prescription;
      if (y.volume.types.includes(s.exercise.type)) prescription = reduceVolume(s.prescription, y.volume);
      else if (s.exercise.type === 'strength') prescription = reduceStrength(s.prescription, y.strength);
      return sameRx(prescription, s.prescription) ? s : { ...s, prescription, adjusted: true };
    });
  }

  // 减重建议里选了「少一组」
  slots = slots.map((s) =>
    ctx.slotChoices?.[s.slotId]?.dropSet && s.prescription.sets > 1
      ? { ...s, prescription: { ...s.prescription, sets: s.prescription.sets - 1 }, adjusted: true }
      : s,
  );

  return { mode: 'normal', slots, banners };
}

/** 当天要做的槽位（去掉被删除的） */
export function activeSlots(plan: SessionPlan): PlannedSlot[] {
  return plan.slots.filter((s) => !s.removed);
}

const WEEKDAY_SHORT = { mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' } as const;

/** 界面上显示的删除原因（激烈全场那一条跟着计划规则走） */
export function removedLabel(program: Program, reason: RemovedReason): string {
  if (reason === 'fullCourt') return `${WEEKDAY_SHORT[program.rules.basketball.intenseFullCourtNextDay.triggerWeekday]}全场后取消`;
  return REMOVED_LABEL[reason];
}
