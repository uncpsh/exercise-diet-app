/**
 * 搜索食物（SPEC 6.3 第 5 种方式）：先个人食物库（常吃的在前），再内置常用食材表。
 * 内置表支持中文名、别名、拼音首字母（如「jx」→ 鸡胸肉）。
 */
import type { BuiltinFood } from '../schema/foods';
import type { MyFood, Nutrition } from '../schema/userData';
import { nameKeyOf } from './nutrition';

export type SearchResult =
  | { kind: 'mine'; key: string; name: string; food: MyFood; nutrition: Nutrition; servingLabel: string | null; servingGrams: number | null; hint: string }
  | { kind: 'builtin'; key: string; name: string; food: BuiltinFood; nutrition: Nutrition; servingLabel: string | null; servingGrams: number | null; hint: string };

const isLatin = (q: string) => /^[a-z0-9]+$/.test(q);

/** 越小越靠前；null 表示不匹配。完全相同（名字或别名）优先于开头相同（「番茄」先出西红柿，再出番茄酱） */
function rankText(query: string, name: string, aliases: string[]): number | null {
  const n = nameKeyOf(name);
  const al = aliases.map(nameKeyOf);
  if (n === query) return 0;
  if (al.includes(query)) return 1;
  if (n.startsWith(query)) return 2;
  if (al.some((a) => a.startsWith(query))) return 3;
  if (n.includes(query)) return 4;
  if (al.some((a) => a.includes(query))) return 5;
  return null;
}

function rankInitials(query: string, initials: readonly string[]): number | null {
  if (!isLatin(query)) return null;
  if (initials.includes(query)) return 1.5;
  if (initials.some((i) => i.startsWith(query))) return 3.5;
  return null;
}

function rankBuiltin(query: string, f: BuiltinFood): number | null {
  return rankText(query, f.name, f.aliases) ?? rankInitials(query, f.initials);
}

export function searchFoods(rawQuery: string, myFoods: readonly MyFood[], builtin: readonly BuiltinFood[], limit = 30): SearchResult[] {
  const query = nameKeyOf(rawQuery);
  if (!query) return [];

  // 从内置表选过的食物，在个人食物库里也能用别名和拼音首字母搜到
  const builtinById = new Map(builtin.map((b) => [b.id, b]));
  const mine = myFoods
    .map((f) => {
      const origin = f.builtinId ? builtinById.get(f.builtinId) : undefined;
      return { f, r: rankText(query, f.name, origin?.aliases ?? []) ?? (origin ? rankInitials(query, origin.initials) : null) };
    })
    .filter((x): x is { f: MyFood; r: number } => x.r !== null)
    // 个人食物库：常吃的、最近吃的在前，其次看匹配程度
    .sort((a, b) => b.f.useCount - a.f.useCount || b.f.lastUsedAt - a.f.lastUsedAt || a.r - b.r)
    .map(({ f }): SearchResult => ({
      kind: 'mine',
      key: `mine:${f.id}`,
      name: f.name,
      food: f,
      nutrition: f.nutrition,
      servingLabel: f.defaultServing?.label ?? null,
      servingGrams: f.defaultServing?.grams ?? null,
      hint: `我吃过 ${f.useCount} 次`,
    }));

  // 个人食物库里已经有的内置食材不再重复列出
  const mineBuiltinIds = new Set(myFoods.map((f) => f.builtinId).filter(Boolean));
  const mineKeys = new Set(myFoods.map((f) => f.nameKey));
  const builtinHits = builtin
    .filter((f) => !mineBuiltinIds.has(f.id) && !mineKeys.has(nameKeyOf(f.name)))
    .map((f) => ({ f, r: rankBuiltin(query, f) }))
    .filter((x): x is { f: BuiltinFood; r: number } => x.r !== null)
    .sort((a, b) => a.r - b.r || a.f.name.length - b.f.name.length)
    .map(({ f }): SearchResult => ({
      kind: 'builtin',
      key: `builtin:${f.id}`,
      name: f.name,
      food: f,
      nutrition: { basis: f.basis, kcal: f.kcal, proteinG: f.proteinG, carbsG: f.carbsG, fatG: f.fatG },
      servingLabel: f.servings[0]?.label ?? null,
      servingGrams: f.servings[0]?.grams ?? null,
      hint: [f.note, f.aliases.length ? `也叫 ${f.aliases.slice(0, 3).join('、')}` : ''].filter(Boolean).join(' · '),
    }));

  return [...mine, ...builtinHits].slice(0, limit);
}
