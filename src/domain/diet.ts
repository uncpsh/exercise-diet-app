/** 饮食目标（SPEC 5.2）、份量缩放、合计。全部纯函数。 */
import { addDays, type IsoDate } from '../lib/date';
import type { LoadType, Program } from '../schema/program';
import type { BasketballLog, BodyWeight, FoodItem, Meal, Profile, Session, Settings } from '../schema/userData';
import type { EffectiveDay } from './calendar';

export const LOAD_LABEL: Record<LoadType, string> = { high: '高负荷', low: '低负荷', rest: '休息', taper: '赛前减量', game: '比赛' };
export const GOAL_LABEL: Record<Profile['goal'], string> = { maintain: '维持', bulk: '增肌', cut: '减脂' };
export const MEAL_LABEL: Record<Meal['mealType'], string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
export const MEAL_ORDER: Meal['mealType'][] = ['breakfast', 'lunch', 'dinner', 'snack'];

/** Mifflin-St Jeor 基础代谢 */
export function bmr(p: Pick<Profile, 'sex' | 'age' | 'heightCm'>, weightKg: number): number {
  return 10 * weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
}

/** 最近 N 天（含当天）的平均体重；没有记录返回 null */
export function averageWeight(weights: readonly BodyWeight[], date: IsoDate, days = 7): number | null {
  const from = addDays(date, -(days - 1));
  const win = weights.filter((w) => w.date >= from && w.date <= date);
  if (!win.length) return null;
  return Math.round((win.reduce((s, w) => s + w.weightKg, 0) / win.length) * 10) / 10;
}

/** 当天的饮食负荷类型和原因 */
export function dietLoadType(
  program: Program,
  eff: EffectiveDay | null,
  session: Session | undefined,
  basketballOnDay: readonly BasketballLog[],
): { loadType: LoadType; reason: string; raisedBy: BasketballLog | null } {
  let loadType: LoadType;
  let reason: string;
  if (!eff) {
    loadType = 'rest';
    reason = '计划外日期，按休息日';
  } else if (eff.dayId === null) {
    loadType = 'rest';
    reason = '休息日（本日训练已挪走）';
  } else {
    const day = program.days[eff.dayId]!;
    loadType = day.loadType;
    reason = day.kind === 'training' ? `${LOAD_LABEL[loadType]}日（${day.label}）` : day.kind === 'game' ? '比赛日' : '休息日';
    const redOption = session?.readiness === 'RED' ? program.rules.adjustments.red.options.find((o) => o.id === session.redOptionId) : undefined;
    if (redOption?.dietLoadType) {
      loadType = redOption.dietLoadType;
      reason = `今天 RED 选择${redOption.label}，按${LOAD_LABEL[loadType]}日`;
    }
  }
  // 记了计划外篮球 → 提升为 high（比赛日本来就是比赛系数，不变）
  const raised = program.rules.basketball.dietLoadType;
  const bb = basketballOnDay[0] ?? null;
  if (bb && loadType !== raised && loadType !== 'game') {
    return { loadType: raised, reason: bb.intenseFullCourt ? '今天打了全场，目标已上调' : '今天打了篮球，目标已上调', raisedBy: bb };
  }
  return { loadType, reason, raisedBy: null };
}

export interface DietTarget {
  kcal: number;
  proteinG: number;
  loadType: LoadType;
  reason: string;
  bmr: number;
  weightKg: number;
  weightSource: 'avg7' | 'profile';
}

export function dailyTarget(
  settings: Pick<Settings, 'profile' | 'diet'>,
  weights: readonly BodyWeight[],
  date: IsoDate,
  load: { loadType: LoadType; reason: string },
): DietTarget | null {
  const profile = settings.profile;
  if (!profile) return null;
  const avg = averageWeight(weights, date, settings.diet.weightAvgDays);
  const weightKg = avg ?? profile.weightKg;
  const base = bmr(profile, weightKg);
  const kcal = base * (settings.diet.loadFactors[load.loadType] ?? 1) * (settings.diet.goalFactors[profile.goal] ?? 1);
  return {
    kcal: Math.round(kcal),
    proteinG: Math.round(weightKg * settings.diet.proteinPerKg),
    loadType: load.loadType,
    reason: load.reason,
    bmr: Math.round(base),
    weightKg,
    weightSource: avg !== null ? 'avg7' : 'profile',
  };
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** 改份量：营养数值按比例变化 */
export function scaleItem(item: FoodItem, servings: number): FoodItem {
  if (servings <= 0 || item.servings <= 0) return item;
  const f = servings / item.servings;
  return {
    ...item,
    servings,
    grams: item.grams === null ? null : Math.round(item.grams * f),
    kcal: Math.round(item.kcal * f),
    proteinG: round1(item.proteinG * f),
    carbsG: round1(item.carbsG * f),
    fatG: round1(item.fatG * f),
  };
}

export interface Totals {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export function itemTotals(items: readonly FoodItem[]): Totals {
  const t = items.reduce((s, i) => ({ kcal: s.kcal + i.kcal, proteinG: s.proteinG + i.proteinG, carbsG: s.carbsG + i.carbsG, fatG: s.fatG + i.fatG }), { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  return { kcal: Math.round(t.kcal), proteinG: round1(t.proteinG), carbsG: round1(t.carbsG), fatG: round1(t.fatG) };
}

export function mealTotals(meals: readonly Meal[]): Totals {
  return itemTotals(meals.flatMap((m) => m.items));
}

/** 按当前时间预选餐次 */
export function defaultMealType(hour: number): Meal['mealType'] {
  if (hour >= 5 && hour < 10) return 'breakfast';
  if (hour >= 10 && hour < 14) return 'lunch';
  if (hour >= 17 && hour < 21) return 'dinner';
  return 'snack';
}
