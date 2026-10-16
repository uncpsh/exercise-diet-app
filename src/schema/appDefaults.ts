/**
 * 与计划无关的默认参数（src/data/appDefaults.json）：饮食系数、喝水目标、睡眠 / 手表判断阈值。
 * 饮食和喝水的参数是「默认值」，用户在设置里改过的存在 settings 里；健康阈值不在设置页开放。
 */
import { z } from 'zod';
import appDefaultsJson from '../data/appDefaults.json';
import { LoadTypeSchema } from './program';

const LoadNumbers = z.record(LoadTypeSchema, z.number().nonnegative());

export const SleepStageSchema = z.enum(['inBed', 'asleep', 'core', 'deep', 'rem', 'awake']);
export type SleepStage = z.output<typeof SleepStageSchema>;

export const AppDefaultsSchema = z.strictObject({
  version: z.literal(1),
  diet: z.strictObject({
    loadFactors: LoadNumbers,
    goalFactors: z.strictObject({ maintain: z.number().positive(), bulk: z.number().positive(), cut: z.number().positive() }),
    proteinPerKg: z.number().positive(),
    weightAvgDays: z.number().int().min(1),
  }),
  water: z.strictObject({
    /** 基础目标 = 体重 × mlPerKg */
    mlPerKg: z.number().positive(),
    /** 按当天负荷类型额外加的量 */
    extraMlByLoadType: LoadNumbers,
    /** 点「+」一次加多少 */
    cupMl: z.number().int().positive(),
    /** 快捷按钮 */
    quickAddMl: z.number().int().positive(),
    trainingDayReminder: z.string(),
  }),
  health: z.strictObject({
    /** 算作「实际睡眠」的分段；卧床和清醒不算 */
    sleepStagesCounted: z.array(SleepStageSchema).min(1),
    /** 睡眠基线：最近 N 天实际睡眠的中位数 */
    sleepBaselineDays: z.number().int().positive(),
    /** 至少有这么多天才算基线 */
    sleepBaselineMinDays: z.number().int().positive(),
    /** 少于这个分钟数直接算「明显不足」 */
    shortSleepMinutes: z.number().int().positive(),
    /** 比基线少这么多分钟算「明显不足」 */
    sleepDeficitMinutes: z.number().int().positive(),
    /** 手表提示至少需要的天数 */
    watchAlertMinDays: z.number().int().positive(),
    /** HRV / 静息心率的对比窗口（天） */
    watchWindowDays: z.number().int().positive(),
    /** HRV 低于 均值 − k × 标准差 触发 */
    hrvSdMultiplier: z.number().positive(),
    /** 静息心率高于 均值 + 这么多 次/分 触发 */
    restingHrRiseBpm: z.number().positive(),
    serverRetentionDays: z.number().int().positive(),
    /** 第一次同步时往前拉多少天（要够算 14 天基线） */
    initialPullDays: z.number().int().positive(),
    /** 进度页睡眠 / 心率 / HRV 趋势的天数 */
    trendDays: z.number().int().positive(),
  }),
  requests: z.strictObject({ timeoutMs: z.number().int().positive() }),
  thumbnails: z.strictObject({ saveByDefault: z.boolean(), maxEdgePx: z.number().int().positive() }),
});
export type AppDefaults = z.output<typeof AppDefaultsSchema>;

export const appDefaults: AppDefaults = AppDefaultsSchema.parse(appDefaultsJson);
