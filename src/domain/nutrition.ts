/**
 * 营养数值换算（SPEC 6.3 / 6.4）：kJ → kcal、每份 → 每 100 g、按实际吃的量算；
 * 个人食物库的同名合并；把一种食物 + 吃的量变成一条食物条目。全部纯函数。
 */
import type { FoodItem, FoodSource, MyFood, Nutrition } from '../schema/userData';

export const KJ_PER_KCAL = 4.184;

export function kjToKcal(kj: number): number {
  return kj / KJ_PER_KCAL;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 营养成分表上读出来的原始数值 */
export interface LabelReading {
  /** 表头写的基准：每 100 g / 每 100 ml / 每份 */
  basis: 'per100g' | 'per100ml' | 'perServing';
  /** 每份多少 g / ml（基准是「每份」时必须有，才能换算成每 100） */
  servingSize: number | null;
  energy: { value: number; unit: 'kcal' | 'kJ' };
  proteinG: number;
  carbsG: number;
  fatG: number;
}

/**
 * 营养成分表 → 统一的营养数值。能量 kJ 换成 kcal；「每份」且知道每份克数时换算成每 100 g（或 ml）。
 * liquid = 每份的单位是 ml 时为 true。
 */
export function nutritionFromLabel(r: LabelReading, liquid = false): Nutrition {
  const kcal = r.energy.unit === 'kJ' ? kjToKcal(r.energy.value) : r.energy.value;
  const values = { kcal, proteinG: r.proteinG, carbsG: r.carbsG, fatG: r.fatG };
  if (r.basis === 'perServing' && r.servingSize && r.servingSize > 0) {
    const f = 100 / r.servingSize;
    return {
      basis: liquid ? 'per100ml' : 'per100g',
      kcal: Math.round(values.kcal * f),
      proteinG: round1(values.proteinG * f),
      carbsG: round1(values.carbsG * f),
      fatG: round1(values.fatG * f),
    };
  }
  return { basis: r.basis, kcal: Math.round(values.kcal), proteinG: round1(values.proteinG), carbsG: round1(values.carbsG), fatG: round1(values.fatG) };
}

/** 吃了多少：克数（每 100 g / ml 的食物）或份数（只知道每份的食物） */
export type Amount = { grams: number } | { servings: number };

/** 按实际吃的量算营养 */
export function nutrientsFor(n: Nutrition, amount: Amount, servingGrams: number | null = null): { grams: number | null; kcal: number; proteinG: number; carbsG: number; fatG: number } {
  let factor: number;
  let grams: number | null;
  if ('grams' in amount) {
    if (n.basis === 'perServing') {
      // 只知道每份的营养时，需要每份克数才能按克算
      if (!servingGrams) throw new Error('这种食物只有每份的营养，请按份数填写');
      factor = amount.grams / servingGrams;
    } else {
      factor = amount.grams / 100;
    }
    grams = amount.grams;
  } else {
    if (n.basis === 'perServing') {
      factor = amount.servings;
      grams = servingGrams ? Math.round(servingGrams * amount.servings) : null;
    } else {
      if (!servingGrams) throw new Error('不知道每份多少克，请按克数填写');
      factor = (servingGrams * amount.servings) / 100;
      grams = Math.round(servingGrams * amount.servings);
    }
  }
  return {
    grams,
    kcal: Math.round(n.kcal * factor),
    proteinG: round1(n.proteinG * factor),
    carbsG: round1(n.carbsG * factor),
    fatG: round1(n.fatG * factor),
  };
}

/** 一种食物 + 吃的量 → 一餐里的一条 */
export function itemFrom(
  food: { name: string; nutrition: Nutrition; servingLabel?: string | null; servingGrams?: number | null },
  amount: Amount,
  source: FoodSource,
  ids: { id: string; myFoodId: string | null },
): FoodItem {
  const v = nutrientsFor(food.nutrition, amount, food.servingGrams ?? null);
  const unit = food.nutrition.basis === 'per100ml' ? 'ml' : 'g';
  const portion =
    'grams' in amount
      ? `${amount.grams} ${unit}`
      : `${amount.servings === 1 ? '' : `${amount.servings} × `}${food.servingLabel ?? '1 份'}${v.grams ? `（约 ${v.grams} ${unit}）` : ''}`;
  return { id: ids.id, name: food.name, portion, servings: 1, ...v, confidence: null, source, myFoodId: ids.myFoodId };
}

// ---------------- 个人食物库 ----------------

/** 同名合并用的名字：全角转半角、去空格、统一小写 */
export function nameKeyOf(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

/** 从一条食物条目推算这种食物的营养：知道克数时换算成每 100 g；否则记成每份 */
export function nutritionOfItem(item: FoodItem, liquid = false): { nutrition: Nutrition; serving: { label: string; grams: number | null } } {
  if (item.grams && item.grams > 0) {
    const f = 100 / item.grams;
    return {
      nutrition: {
        basis: liquid ? 'per100ml' : 'per100g',
        kcal: Math.round(item.kcal * f),
        proteinG: round1(item.proteinG * f),
        carbsG: round1(item.carbsG * f),
        fatG: round1(item.fatG * f),
      },
      serving: { label: item.portion || `${item.grams} g`, grams: item.grams },
    };
  }
  const s = item.servings > 0 ? item.servings : 1;
  return {
    nutrition: { basis: 'perServing', kcal: Math.round(item.kcal / s), proteinG: round1(item.proteinG / s), carbsG: round1(item.carbsG / s), fatG: round1(item.fatG / s) },
    serving: { label: item.portion || '1 份', grams: null },
  };
}

/**
 * 保存一餐时把一条食物存进个人食物库：同名（nameKey 相同）合并成一条，营养用最近这次的，使用次数 +1。
 * 明确给了营养（扫码、营养成分表、内置表）时用给的，否则从这条食物推算。
 */
export function mergeIntoLibrary(
  existing: MyFood | null,
  item: FoodItem,
  opts: { id: string; now: number; nutrition?: Nutrition; serving?: { label: string; grams: number | null } | null; barcode?: string | null; builtinId?: string | null },
): MyFood {
  const derived = opts.nutrition ? { nutrition: opts.nutrition, serving: opts.serving ?? null } : nutritionOfItem(item);
  if (existing) {
    return {
      ...existing,
      name: item.name,
      nutrition: derived.nutrition,
      defaultServing: derived.serving ?? existing.defaultServing,
      barcode: opts.barcode ?? existing.barcode,
      builtinId: opts.builtinId ?? existing.builtinId,
      useCount: existing.useCount + 1,
      lastUsedAt: opts.now,
      updatedAt: opts.now,
    };
  }
  return {
    id: opts.id,
    name: item.name,
    nameKey: nameKeyOf(item.name),
    nutrition: derived.nutrition,
    defaultServing: derived.serving ?? null,
    barcode: opts.barcode ?? null,
    source: opts.builtinId ? 'builtin' : item.source,
    builtinId: opts.builtinId ?? null,
    useCount: 1,
    lastUsedAt: opts.now,
    createdAt: opts.now,
    updatedAt: opts.now,
  };
}
