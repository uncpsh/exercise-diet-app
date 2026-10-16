/**
 * 内置常用食材表（src/data/foods.json，阶段六由 scripts/build-foods 从 USDA 公开下载的数据生成，打包进 App 离线可用）。
 * 搜索顺序：个人食物库 → 内置表；支持中文名、别名、拼音首字母（首字母在生成时算好，App 里不需要拼音库）。
 */
import { z } from 'zod';

export const FoodCategorySchema = z.enum([
  'meat', // 肉类
  'seafood', // 水产
  'egg', // 蛋
  'dairy', // 奶
  'soy', // 豆制品
  'staple', // 主食
  'vegetable', // 蔬菜
  'fruit', // 水果
  'nut', // 坚果
  'oil', // 食用油
  'supplement', // 运动补剂
  'other',
]);

export const BuiltinFoodSchema = z.strictObject({
  /** 稳定 id，如 "chicken-breast" */
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** 中文名，如「鸡胸肉」 */
  name: z.string().min(1),
  /** 常见别名，如 ["鸡胸", "鸡脯肉"] */
  aliases: z.array(z.string().min(1)),
  /** 名称和别名的拼音首字母（小写），如 ["jxr", "jx", "jpr"] */
  initials: z.array(z.string().regex(/^[a-z0-9]+$/)),
  category: FoodCategorySchema,
  /** 每 100 g（饮品为每 100 ml）的营养 */
  basis: z.enum(['per100g', 'per100ml']),
  kcal: z.number().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  /** 常用份量，如 [{ label: "1 个", grams: 50 }] */
  servings: z.array(z.strictObject({ label: z.string(), grams: z.number().positive() })),
  /** USDA FoodData Central 的条目编号，便于核对；通用值（如乳清蛋白）为 null */
  fdcId: z.number().int().positive().nullable(),
  /** 生成时的说明，如「米饭按熟重」 */
  note: z.string().optional(),
});
export type BuiltinFood = z.output<typeof BuiltinFoodSchema>;

export const FoodTableSchema = z
  .strictObject({
    version: z.literal(1),
    /** 数据来源说明 */
    source: z.string(),
    generatedAt: z.string(),
    foods: z.array(BuiltinFoodSchema),
  })
  .superRefine((t, ctx) => {
    const ids = new Set<string>();
    for (const [i, f] of t.foods.entries()) {
      if (ids.has(f.id)) ctx.addIssue({ code: 'custom', path: ['foods', i, 'id'], message: `id 重复：${f.id}` });
      ids.add(f.id);
    }
  });
export type FoodTable = z.output<typeof FoodTableSchema>;
