/** SPEC 第 11 节：喝水目标、撤销最后一次 */
import { describe, expect, it } from 'vitest';
import { program } from '../data/program';
import { createDefaultSettings } from '../data/defaultSettings';
import { effectiveDay } from './calendar';
import { dietLoadType } from './diet';
import { lastWaterLog, waterTarget, waterTotal } from './water';
import { makeBasketball } from './testUtils';
import type { Profile, WaterLog } from '../schema/userData';

const water = createDefaultSettings(0).water;
const profile: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, goal: 'maintain' };
const load = (date: string, bb: ReturnType<typeof makeBasketball>[] = []) => dietLoadType(program, effectiveDay(program, date, []), undefined, bb);
const target = (date: string, bb: ReturnType<typeof makeBasketball>[] = []) => waterTarget(water, profile, [], date, load(date, bb))!;

describe('喝水目标', () => {
  it('体重 × 35 ml，各负荷类型的额外量', () => {
    expect(target('2026-10-14')).toMatchObject({ loadType: 'high', baseMl: 2800, extraMl: 750, ml: 3550, reason: '高负荷日 +750 ml' }); // C 日
    expect(target('2026-10-13')).toMatchObject({ loadType: 'low', ml: 2800, reason: '低负荷日' }); // B 日
    expect(target('2026-10-15')).toMatchObject({ loadType: 'rest', ml: 2800 });
    expect(target('2026-10-26')).toMatchObject({ loadType: 'taper', ml: 3050 }); // 比赛周训练日 +250
    expect(target('2026-11-01')).toMatchObject({ loadType: 'game', ml: 3550 }); // 比赛日 +750
  });

  it('打篮球上调成高负荷的那天也 +750 ml', () => {
    expect(target('2026-10-15', [makeBasketball({ date: '2026-10-15', intenseFullCourt: true })])).toMatchObject({ loadType: 'high', ml: 3550 });
  });

  it('体重用最近 7 天平均；完全没有体重时不给目标', () => {
    const t = waterTarget(water, profile, [{ date: '2026-10-14', weightKg: 90, updatedAt: 0 }], '2026-10-14', { loadType: 'rest' })!;
    expect(t.ml).toBe(3150);
    expect(waterTarget(water, null, [], '2026-10-14', { loadType: 'rest' })).toBeNull();
  });

  it('设置里改过的参数生效', () => {
    const custom = { ...water, mlPerKg: 40, extraMlByLoadType: { ...water.extraMlByLoadType, high: 1000 } };
    expect(waterTarget(custom, profile, [], '2026-10-14', { loadType: 'high' })!.ml).toBe(4200);
  });
});

describe('喝水记录', () => {
  const log = (id: string, ml: number, createdAt: number, at = createdAt): WaterLog => ({ id, date: '2026-10-14', at, ml, createdAt });

  it('合计；撤销的是最后记的那一次（即使补记的时间更早）', () => {
    const logs = [log('a', 250, 1), log('b', 250, 2), log('c', 500, 3, 0)];
    expect(waterTotal(logs)).toBe(1000);
    expect(lastWaterLog(logs)!.id).toBe('c');
    const afterUndo = logs.filter((l) => l.id !== lastWaterLog(logs)!.id);
    expect(waterTotal(afterUndo)).toBe(500);
    expect(lastWaterLog([])).toBeUndefined();
  });
});
