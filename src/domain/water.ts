/** 喝水目标（SPEC 第 7 节）：体重 × 35 ml，高负荷 / 比赛日 +750 ml，赛前减量日 +250 ml。纯函数。 */
import type { LoadType } from '../schema/program';
import type { BodyWeight, Profile, Settings, WaterLog } from '../schema/userData';
import { averageWeight, LOAD_LABEL } from './diet';

export interface WaterTarget {
  ml: number;
  baseMl: number;
  extraMl: number;
  weightKg: number;
  loadType: LoadType;
  /** 如「高负荷日 +750 ml」 */
  reason: string;
}

/** 体重和饮食目标用的一样：最近 7 天平均，没有就用设置里的体重；都没有返回 null */
export function waterTarget(
  water: Settings['water'],
  profile: Profile | null,
  weights: readonly BodyWeight[],
  date: string,
  load: { loadType: LoadType },
  avgDays = 7,
): WaterTarget | null {
  const weightKg = averageWeight(weights, date, avgDays) ?? profile?.weightKg ?? null;
  if (weightKg === null) return null;
  const baseMl = Math.round(weightKg * water.mlPerKg);
  const extraMl = water.extraMlByLoadType[load.loadType] ?? 0;
  return {
    ml: Math.round((baseMl + extraMl) / 10) * 10,
    baseMl,
    extraMl,
    weightKg,
    loadType: load.loadType,
    reason: extraMl > 0 ? `${LOAD_LABEL[load.loadType]}日 +${extraMl} ml` : `${LOAD_LABEL[load.loadType]}日`,
  };
}

export function waterTotal(logs: readonly WaterLog[]): number {
  return logs.reduce((s, l) => s + l.ml, 0);
}

/** 「撤销最后一次」撤的是最后记的那一条（按记录时间，不按喝水时间） */
export function lastWaterLog(logs: readonly WaterLog[]): WaterLog | undefined {
  return [...logs].sort((a, b) => b.createdAt - a.createdAt || b.at - a.at)[0];
}
