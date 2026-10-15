/**
 * 力量自动进阶（PDF 第 5 页 / SPEC 4.5）。
 * 只根据该动作「最近一次有记录的训练」推导，不存储；改了历史记录，结果自动跟着变。
 */
import type { Exercise, Program } from '../schema/program';
import type { SetLog } from '../schema/userData';
import { formatRange } from './format';

export interface HistoryEntry {
  sessionId: string;
  date: string;
  startedAt: number | null;
  /** 这次训练里该动作的全部记录 */
  logs: SetLog[];
}

export interface LastSummary {
  date: string;
  weightKg: number | null;
  /** 如「3×3」「3×6/5/5」 */
  text: string;
  lastRpe: number | null;
}

export type Suggestion =
  | { kind: 'none'; reason: string; last: null }
  | { kind: 'bodyweight'; reason: string; last: LastSummary }
  | { kind: 'increase' | 'hold' | 'decrease'; weightKg: number; reason: string; dropSetOption: boolean; last: LastSummary };

export interface ProgressionInput {
  program: Program;
  exercise: Exercise;
  /** 要给建议的这次训练所在周 */
  week: number;
  /** 本周处方组数 / 上周同一槽位处方组数（用于「加组的当周不加重」） */
  currentSets: number;
  prevWeekSets: number | null;
  /** 该动作的加重步长 kg */
  incrementKg: number;
  /** 不含当前这次训练 */
  history: readonly HistoryEntry[];
}

export function roundToStep(x: number, step: number): number {
  return Math.round(Math.round(x / step) * step * 100) / 100;
}

function latest(history: readonly HistoryEntry[]): HistoryEntry | undefined {
  return [...history]
    .filter((h) => h.logs.some((l) => l.completed))
    .sort((a, b) => (a.date === b.date ? (b.startedAt ?? 0) - (a.startedAt ?? 0) : a.date < b.date ? 1 : -1))[0];
}

interface Analysis {
  weightKg: number | null;
  targetSets: number;
  doneSets: number;
  /** 每组次数（分侧动作取两侧较少的一侧） */
  repsPerSet: number[];
  targetReps: { min: number; max: number } | null;
  lastRpe: number | null;
  allGreen: boolean;
  colors: Set<string>;
}

function analyze(entry: HistoryEntry, exercise: Exercise): Analysis {
  const logs = entry.logs.filter((l) => l.completed);
  const bySet = new Map<number, SetLog[]>();
  for (const l of logs) bySet.set(l.setIndex, [...(bySet.get(l.setIndex) ?? []), l]);
  const sides = exercise.perSide ? 2 : 1;
  const targetSets = Math.max(...logs.map((l) => l.targetSets ?? 0), bySet.size);
  const repsPerSet: number[] = [];
  let doneSets = 0;
  for (let i = 0; i < targetSets; i++) {
    const set = bySet.get(i) ?? [];
    if (set.length >= sides) {
      doneSets++;
      repsPerSet.push(Math.min(...set.map((l) => l.reps ?? 0)));
    }
  }
  const withRpe = logs.filter((l) => l.rpe !== null).sort((a, b) => a.setIndex - b.setIndex || a.loggedAt - b.loggedAt);
  const weights = logs.map((l) => l.weightKg).filter((w): w is number => w !== null);
  const colors = new Set(logs.map((l) => l.readiness));
  return {
    weightKg: weights.length ? Math.max(...weights) : null,
    targetSets,
    doneSets,
    repsPerSet,
    targetReps: logs.find((l) => l.targetReps)?.targetReps ?? null,
    lastRpe: withRpe.length ? withRpe[withRpe.length - 1]!.rpe : null,
    allGreen: colors.size === 1 && colors.has('GREEN'),
    colors,
  };
}

function summary(entry: HistoryEntry, a: Analysis, exercise: Exercise): LastSummary {
  const reps = [...new Set(a.repsPerSet)];
  const side = exercise.perSide ? '/侧' : '';
  const text = a.doneSets === 0 ? '未完成' : reps.length === 1 ? `${a.doneSets}×${reps[0]}${side}` : `${a.doneSets}×${a.repsPerSet.join('/')}${side}`;
  return { date: entry.date, weightKg: a.weightKg, text, lastRpe: a.lastRpe };
}

export function suggestLoad(input: ProgressionInput): Suggestion {
  const { exercise, program } = input;
  const rules = program.rules.progression;
  const entry = latest(input.history);
  if (!entry) return { kind: 'none', reason: '第一次做，先输入重量', last: null };

  const a = analyze(entry, exercise);
  const last = summary(entry, a, exercise);
  if (exercise.isBodyweight) return { kind: 'bodyweight', reason: `自重动作，上次 ${last.text}`, last };
  if (a.weightKg === null) return { kind: 'none', reason: '上次没有记重量，先输入重量', last: null };

  const w = a.weightKg;
  const hold = (reason: string): Suggestion => ({ kind: 'hold', weightKg: w, reason: `${reason} → 保持 ${w} kg`, dropSetOption: false, last });

  if (!exercise.autoProgress) return { kind: 'hold', weightKg: w, reason: `上次 ${w} kg（该动作不自动加重）`, dropSetOption: false, last };
  if (!a.allGreen) {
    const color = a.colors.has('RED') ? 'RED' : 'YELLOW';
    return hold(`上次状态 ${color}，不作为加重依据`);
  }
  if (a.lastRpe !== null && a.lastRpe >= rules.decrease.minLastSetRpe) {
    let down = roundToStep(w * (1 - rules.decrease.loadPct / 100), input.incrementKg);
    if (down >= w) down = Math.max(0, roundToStep(w - input.incrementKg, input.incrementKg));
    return {
      kind: 'decrease',
      weightKg: down,
      reason: `上次末组 RPE ${a.lastRpe} → 减重 ${rules.decrease.loadPct}%（${w} → ${down} kg），也可以保持重量少做一组`,
      dropSetOption: rules.decrease.options.includes('dropSet'),
      last,
    };
  }
  const target = a.targetReps;
  if (a.doneSets < a.targetSets) return hold(`上次只完成 ${a.doneSets}/${a.targetSets} 组`);
  if (target && a.repsPerSet.some((r) => r < target.min)) return hold(`上次有组没达到 ${target.min} 次`);
  if (a.lastRpe === null) return hold('上次没记末组 RPE');
  if (a.lastRpe >= rules.holdLastSetRpe) return hold(`上次末组 RPE ${a.lastRpe}`);
  if (target && target.max > target.min && a.repsPerSet.some((r) => r < target.max)) {
    return hold(`次数还没全部达到上限 ${target.max} 次`);
  }
  if (rules.noIncreaseWeeks.includes(input.week)) return hold(`W${input.week} 不冲纪录`);
  if (rules.noIncreaseWhenSetsIncreasedVsPrevWeek && input.prevWeekSets !== null && input.currentSets > input.prevWeekSets) {
    return hold(`本周比上周多了组（${input.prevWeekSets}→${input.currentSets} 组）`);
  }
  if (a.lastRpe > rules.increase.maxLastSetRpe) return hold(`上次末组 RPE ${a.lastRpe}`);

  const up = roundToStep(w + input.incrementKg, input.incrementKg / 2);
  const repsText = target ? formatRange(target) : String(a.repsPerSet[0] ?? '');
  return {
    kind: 'increase',
    weightKg: up,
    reason: `上次 ${a.targetSets}×${repsText}${exercise.perSide ? '/侧' : ''} 全部完成，末组 RPE ${a.lastRpe} → +${input.incrementKg} kg`,
    dropSetOption: false,
    last,
  };
}

/** 该动作的加重步长：设置里单独改过的优先，否则按上肢 / 下肢默认 */
export function incrementFor(program: Program, exerciseId: string, overrides: Record<string, number>): number {
  const own = overrides[exerciseId];
  if (own) return own;
  const region = program.exercises[exerciseId]?.bodyRegion;
  const inc = program.rules.progression.incrementKg;
  return region === 'upper' ? inc.upper.default : inc.lower.default;
}
