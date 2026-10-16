/** SPEC 第 11 节：营养成分表换算、食材搜索、个人食物库 */
import { describe, expect, it } from 'vitest';
import foodsJson from '../data/foods.json';
import { FoodTableSchema } from '../schema/foods';
import type { FoodItem, MyFood } from '../schema/userData';
import { itemFrom, kjToKcal, mergeIntoLibrary, nameKeyOf, nutrientsFor, nutritionFromLabel, nutritionOfItem } from './nutrition';
import { searchFoods } from './foodSearch';

const table = FoodTableSchema.parse(foodsJson);
const now = 1_760_000_000_000;

function myFood(p: Partial<MyFood> & Pick<MyFood, 'id' | 'name'>): MyFood {
  return {
    nameKey: nameKeyOf(p.name),
    nutrition: { basis: 'per100g', kcal: 100, proteinG: 10, carbsG: 10, fatG: 1 },
    defaultServing: null,
    barcode: null,
    source: 'manual',
    builtinId: null,
    useCount: 1,
    lastUsedAt: now,
    createdAt: now,
    updatedAt: now,
    ...p,
  };
}

describe('营养成分表换算', () => {
  it('kJ → kcal（1 kcal = 4.184 kJ）', () => {
    expect(kjToKcal(4184)).toBe(1000);
    expect(Math.round(kjToKcal(1500))).toBe(359);
  });

  it('每 100 g、能量写 kJ：直接换算成 kcal', () => {
    const n = nutritionFromLabel({ basis: 'per100g', servingSize: null, energy: { value: 1500, unit: 'kJ' }, proteinG: 8.2, carbsG: 60, fatG: 12.5 });
    expect(n).toEqual({ basis: 'per100g', kcal: 359, proteinG: 8.2, carbsG: 60, fatG: 12.5 });
  });

  it('每份 → 每 100 g（每份 30 g）', () => {
    const n = nutritionFromLabel({ basis: 'perServing', servingSize: 30, energy: { value: 120, unit: 'kcal' }, proteinG: 24, carbsG: 3, fatG: 1.5 });
    expect(n).toEqual({ basis: 'per100g', kcal: 400, proteinG: 80, carbsG: 10, fatG: 5 });
  });

  it('饮品每份 250 ml、能量 kJ → 每 100 ml', () => {
    const n = nutritionFromLabel({ basis: 'perServing', servingSize: 250, energy: { value: 690, unit: 'kJ' }, proteinG: 8, carbsG: 12, fatG: 9 }, true);
    expect(n).toEqual({ basis: 'per100ml', kcal: 66, proteinG: 3.2, carbsG: 4.8, fatG: 3.6 });
  });

  it('按实际吃的克数计算', () => {
    const per100 = { basis: 'per100g' as const, kcal: 359, proteinG: 8.2, carbsG: 60, fatG: 12.5 };
    expect(nutrientsFor(per100, { grams: 45 })).toEqual({ grams: 45, kcal: 162, proteinG: 3.7, carbsG: 27, fatG: 5.6 });
    expect(nutrientsFor(per100, { servings: 2 }, 30)).toEqual({ grams: 60, kcal: 215, proteinG: 4.9, carbsG: 36, fatG: 7.5 });
  });

  it('只知道每份的食物：按份算；没有每份克数时不能按克算', () => {
    const perServing = { basis: 'perServing' as const, kcal: 750, proteinG: 32, carbsG: 95, fatG: 24 };
    expect(nutrientsFor(perServing, { servings: 0.5 })).toMatchObject({ grams: null, kcal: 375, proteinG: 16 });
    expect(() => nutrientsFor(perServing, { grams: 200 })).toThrow('按份数填写');
    expect(nutrientsFor(perServing, { grams: 225 }, 450)).toMatchObject({ kcal: 375 });
  });

  it('一种食物 + 吃的量 → 一条食物条目', () => {
    const item = itemFrom({ name: '鸡胸肉', nutrition: { basis: 'per100g', kcal: 120, proteinG: 22.5, carbsG: 0, fatG: 2.6 } }, { grams: 150 }, 'search', { id: 'i1', myFoodId: null });
    expect(item).toMatchObject({ name: '鸡胸肉', portion: '150 g', grams: 150, kcal: 180, proteinG: 33.8, carbsG: 0, fatG: 3.9, source: 'search' });
  });
});

describe('内置常用食材表', () => {
  it('收录 200–300 种，覆盖各类', () => {
    expect(table.foods.length).toBeGreaterThanOrEqual(200);
    expect(table.foods.length).toBeLessThanOrEqual(300);
    for (const c of ['meat', 'seafood', 'egg', 'dairy', 'soy', 'staple', 'vegetable', 'fruit', 'nut', 'oil', 'supplement']) {
      expect(table.foods.some((f) => f.category === c), c).toBe(true);
    }
  });

  it('关键食材数值合理（每 100 g）', () => {
    const f = (id: string) => table.foods.find((x) => x.id === id)!;
    expect(f('chicken-breast')).toMatchObject({ kcal: 120, proteinG: 22.5 });
    expect(f('rice-cooked')).toMatchObject({ kcal: 130, note: '熟重' });
    expect(f('egg').servings[0]).toEqual({ label: '1 个', grams: 50 });
    expect(f('whey-protein').fdcId).toBeNull();
  });
});

describe('食材搜索', () => {
  const foods = table.foods;

  it('中文名、别名、拼音首字母都能搜到', () => {
    expect(searchFoods('鸡胸', [], foods)[0]!.name).toBe('鸡胸肉');
    expect(searchFoods('鸡脯肉', [], foods)[0]!.name).toBe('鸡胸肉');
    expect(searchFoods('jxr', [], foods)[0]!.name).toBe('鸡胸肉');
    expect(searchFoods('JX', [], foods).map((r) => r.name)).toContain('鸡胸肉');
    expect(searchFoods('番茄', [], foods)[0]!.name).toBe('西红柿');
    expect(searchFoods('mf', [], foods)[0]!.name).toBe('米饭');
    expect(searchFoods('上海青', [], foods)[0]!.name).toBe('小白菜');
    expect(searchFoods('  ', [], foods)).toEqual([]);
    expect(searchFoods('不存在的食物', [], foods)).toEqual([]);
  });

  it('个人食物库优先，常吃的在前；已在库里的内置食材不重复出现', () => {
    const mine = [
      myFood({ id: 'a', name: '鸡胸肉沙拉', useCount: 2 }),
      myFood({ id: 'b', name: '鸡胸肉', useCount: 9, builtinId: 'chicken-breast', nutrition: { basis: 'per100g', kcal: 120, proteinG: 22.5, carbsG: 0, fatG: 2.6 } }),
    ];
    const r = searchFoods('鸡胸', mine, foods);
    expect(r.slice(0, 2).map((x) => [x.kind, x.name])).toEqual([
      ['mine', '鸡胸肉'],
      ['mine', '鸡胸肉沙拉'],
    ]);
    expect(r.filter((x) => x.name === '鸡胸肉')).toHaveLength(1);
    expect(r.some((x) => x.kind === 'builtin' && x.name === '鸡胸肉（熟）')).toBe(true);
    // 从内置表来的个人食物也能用拼音首字母和别名搜到
    expect(searchFoods('jx', mine, foods)[0]).toMatchObject({ kind: 'mine', name: '鸡胸肉' });
    expect(searchFoods('鸡脯肉', mine, foods)[0]).toMatchObject({ kind: 'mine', name: '鸡胸肉' });
  });
});

describe('个人食物库', () => {
  const item = (p: Partial<FoodItem>): FoodItem => ({
    id: 'i', name: '某品牌酸奶', portion: '1 杯（200 g）', servings: 1, grams: 200, kcal: 144, proteinG: 6.2, carbsG: 19.6, fatG: 4.6, confidence: null, source: 'manual', myFoodId: null, ...p,
  });

  it('同名合并：全角 / 空格 / 大小写不同也算同名', () => {
    expect(nameKeyOf('ＡＢＣ 酸奶')).toBe(nameKeyOf('abc酸奶'));
  });

  it('新食物：知道克数时存成每 100 g', () => {
    const f = mergeIntoLibrary(null, item({}), { id: 'mf1', now });
    expect(f).toMatchObject({ name: '某品牌酸奶', useCount: 1, nutrition: { basis: 'per100g', kcal: 72, proteinG: 3.1, carbsG: 9.8, fatG: 2.3 }, defaultServing: { grams: 200 } });
  });

  it('不知道克数（拍照估算的整份菜）：存成每份', () => {
    const f = mergeIntoLibrary(null, item({ name: '宫保鸡丁盖饭', grams: null, portion: '1 份', servings: 1, kcal: 750 }), { id: 'mf2', now });
    expect(f.nutrition).toMatchObject({ basis: 'perServing', kcal: 750 });
    expect(nutritionOfItem(item({ grams: null, servings: 2, kcal: 300 })).nutrition.kcal).toBe(150);
  });

  it('再次记同名食物：合并成一条，用最近的营养，次数 +1；条码和来源保留', () => {
    const first = mergeIntoLibrary(null, item({}), { id: 'mf1', now, barcode: '6901234567892' });
    const again = mergeIntoLibrary(first, item({ grams: 100, kcal: 80 }), { id: 'ignored', now: now + 1000 });
    expect(again).toMatchObject({ id: 'mf1', useCount: 2, lastUsedAt: now + 1000, barcode: '6901234567892', nutrition: { kcal: 80 } });
  });
});
