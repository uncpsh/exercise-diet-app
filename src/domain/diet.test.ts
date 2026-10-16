/** SPEC 第 8 节饮食相关单元测试：目标计算、篮球上调、份量缩放 */
import { describe, expect, it } from 'vitest';
import { program } from '../data/program';
import { createDefaultSettings } from '../data/defaultSettings';
import { effectiveDay } from './calendar';
import { averageWeight, bmr, dailyTarget, defaultMealType, dietLoadType, itemTotals, scaleItem } from './diet';
import { makeBasketball, makeMove, makeSession } from './testUtils';
import type { BodyWeight, FoodItem, Profile } from '../schema/userData';

const profile: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, goal: 'maintain' };
const settings = { ...createDefaultSettings(0), profile };
const day = (date: string, moves = [] as ReturnType<typeof makeMove>[]) => effectiveDay(program, date, moves);
const target = (date: string, o: { weights?: BodyWeight[]; basketball?: ReturnType<typeof makeBasketball>[]; goal?: Profile['goal']; session?: ReturnType<typeof makeSession> } = {}) =>
  dailyTarget({ ...settings, profile: { ...profile, goal: o.goal ?? 'maintain' } }, o.weights ?? [], date, dietLoadType(program, day(date), o.session, o.basketball ?? []))!;

describe('饮食目标', () => {
  it('Mifflin-St Jeor：男 30 岁 180 cm 80 kg = 1780；女同条件 = 1614', () => {
    expect(bmr(profile, 80)).toBe(1780);
    expect(bmr({ ...profile, sex: 'female' }, 80)).toBe(1614);
  });

  it('热量 = 基础代谢 × 负荷系数 × 目标系数；蛋白质 = 体重 × 1.8', () => {
    const c = target('2026-10-14'); // W4 周三 C 日
    expect(c).toMatchObject({ loadType: 'high', reason: '高负荷日（C 日）', kcal: Math.round(1780 * 1.8), proteinG: 144 });
    expect(target('2026-10-13')).toMatchObject({ loadType: 'low', reason: '低负荷日（B 日）', kcal: Math.round(1780 * 1.6) });
    expect(target('2026-10-15')).toMatchObject({ loadType: 'rest', reason: '休息日', kcal: Math.round(1780 * 1.45) });
    expect(target('2026-10-26')).toMatchObject({ loadType: 'taper', kcal: Math.round(1780 * 1.6) });
    expect(target('2026-11-01')).toMatchObject({ loadType: 'game', reason: '比赛日', kcal: Math.round(1780 * 1.8) });
    expect(target('2026-10-14', { goal: 'bulk' }).kcal).toBe(Math.round(1780 * 1.8 * 1.1));
    expect(target('2026-10-14', { goal: 'cut' }).kcal).toBe(Math.round(1780 * 1.8 * 0.85));
  });

  it('体重用最近 7 天平均；没有就用设置里的体重', () => {
    const weights: BodyWeight[] = [
      { date: '2026-10-06', weightKg: 90, updatedAt: 0 }, // 超出 7 天窗口
      { date: '2026-10-10', weightKg: 79, updatedAt: 0 },
      { date: '2026-10-14', weightKg: 81, updatedAt: 0 },
    ];
    expect(averageWeight(weights, '2026-10-14')).toBe(80);
    const t = target('2026-10-14', { weights });
    expect([t.weightKg, t.weightSource, t.proteinG]).toEqual([80, 'avg7', 144]);
    expect(target('2026-10-14').weightSource).toBe('profile');
    const heavier = target('2026-10-14', { weights: [{ date: '2026-10-14', weightKg: 85, updatedAt: 0 }] });
    expect([heavier.kcal, heavier.proteinG]).toEqual([Math.round(bmr(profile, 85) * 1.8), 153]);
  });

  it('记了篮球 → 当天负荷类型提升为 high，并说明原因', () => {
    const rest = target('2026-10-15', { basketball: [makeBasketball({ date: '2026-10-15', intenseFullCourt: true })] });
    expect(rest).toMatchObject({ loadType: 'high', reason: '今天打了全场，目标已上调', kcal: Math.round(1780 * 1.8) });
    const low = target('2026-10-13', { basketball: [makeBasketball({ date: '2026-10-13', intenseFullCourt: false, rpe: 5 })] });
    expect(low).toMatchObject({ loadType: 'high', reason: '今天打了篮球，目标已上调' });
    expect(target('2026-10-14', { basketball: [makeBasketball({ date: '2026-10-14' })] }).reason).toBe('高负荷日（C 日）');
  });

  it('RED 选择休息 → 降为 rest；挪走的训练日按休息', () => {
    const session = makeSession({ date: '2026-10-14', week: 4, dayId: 'C', readiness: 'RED', redOptionId: 'rest', status: 'rested' });
    expect(target('2026-10-14', { session })).toMatchObject({ loadType: 'rest', reason: '今天 RED 选择休息，按休息日' });
    const moves = [makeMove({ fromDate: '2026-10-16', toDate: '2026-10-15', dayId: 'D', week: 4 })];
    expect(dietLoadType(program, day('2026-10-16', moves), undefined, [])).toMatchObject({ loadType: 'rest' });
    expect(dietLoadType(program, day('2026-10-15', moves), undefined, [])).toMatchObject({ loadType: 'low', reason: '低负荷日（D 日）' });
  });

  it('不受步数和手表消耗影响：同步了大量步数和手表数据，目标不变', () => {
    const before = target('2026-10-15');
    // 目标只由个人信息、体重和训练负荷决定；设置里的同步状态、healthDaily 都不是输入
    const synced = { ...settings, sync: { token: 'x', lastPulledAt: 1, lastReceivedAt: 1 } };
    const after = dailyTarget(synced, [], '2026-10-15', dietLoadType(program, day('2026-10-15'), undefined, []))!;
    expect(after).toEqual(before);
    expect(dailyTarget.length).toBe(4);
  });

  it('没填个人信息时不给目标', () => {
    expect(dailyTarget({ ...settings, profile: null }, [], '2026-10-14', { loadType: 'high', reason: '' })).toBeNull();
  });
});

describe('份量缩放与合计', () => {
  const rice: FoodItem = { id: 'r', name: '米饭', portion: '1 碗（约 200 g）', servings: 1, grams: 200, kcal: 232, proteinG: 5.2, carbsG: 51, fatG: 0.6, confidence: 'high', source: 'search', myFoodId: null };

  it('份量改变时营养数值按比例变化', () => {
    expect(scaleItem(rice, 1.5)).toMatchObject({ servings: 1.5, grams: 300, kcal: 348, proteinG: 7.8, carbsG: 76.5, fatG: 0.9 });
    expect(scaleItem(scaleItem(rice, 0.5), 1)).toMatchObject({ kcal: 232, proteinG: 5.2, carbsG: 51 });
    expect(scaleItem(rice, 0)).toBe(rice);
  });

  it('合计', () => {
    expect(itemTotals([rice, scaleItem(rice, 2)])).toEqual({ kcal: 696, proteinG: 15.6, carbsG: 153, fatG: 1.8 });
  });

  it('按时间预选餐次', () => {
    expect([7, 12, 15, 19, 23].map(defaultMealType)).toEqual(['breakfast', 'lunch', 'snack', 'dinner', 'snack']);
  });
});
