/**
 * 生成内置常用食材表 src/data/foods.json：npm run foods:build
 * 营养数值取自 USDA FoodData Central「SR Legacy」公开数据（每 100 g），中文名、别名、份量见 catalog.ts。
 * 加 --check 只打印对照表、不写文件。
 */
import { writeFileSync } from 'node:fs';
import { pinyin } from 'pinyin-pro';
import { CATALOG, type CatalogEntry } from './catalog';
import { loadUsda, SR_LEGACY_URL, type UsdaFood } from './usda';
import { FoodTableSchema, type BuiltinFood } from '../../src/schema/foods';

const checkOnly = process.argv.includes('--check');

/** 拼音首字母：鸡胸肉 → jxr；括号里的说明（如「（熟）」）不算 */
export function initialsOf(text: string): string {
  const core = text.replace(/[（(][^）)]*[）)]/g, '').replace(/[^一-龥a-zA-Z0-9]/g, '');
  return pinyin(core, { pattern: 'first', toneType: 'none', type: 'array' })
    .join('')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function resolve(e: CatalogEntry, foods: UsdaFood[]): UsdaFood | string {
  if (e.fdc) return foods.find((f) => f.fdcId === e.fdc) ?? `找不到 fdc ${e.fdc}`;
  const parts = e.q!.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const exclude = (e.x ?? []).map((s) => s.toLowerCase());
  const exact = foods.find((f) => f.description.toLowerCase() === e.q!.toLowerCase());
  if (exact) return exact;
  const hits = foods
    .filter((f) => {
      const d = f.description.toLowerCase();
      return parts.every((p) => d.includes(p)) && !exclude.some((x) => d.includes(x));
    })
    .sort((a, b) => a.description.length - b.description.length);
  return hits[0] ?? `没有条目同时包含：${parts.join(' / ')}`;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

const usda = await loadUsda();
const problems: string[] = [];
const rows: string[] = [];
const foods: BuiltinFood[] = [];

for (const e of CATALOG) {
  let values: { kcal: number; proteinG: number; carbsG: number; fatG: number };
  let fdcId: number | null = null;
  let label: string;
  if (e.generic) {
    values = e.generic;
    label = `通用值：${e.generic.from}`;
  } else {
    const r = resolve(e, usda);
    if (typeof r === 'string') {
      problems.push(`${e.id}（${e.name}）：${r}`);
      continue;
    }
    if (r.kcal === null || r.proteinG === null || r.carbsG === null || r.fatG === null) {
      problems.push(`${e.id}（${e.name}）：USDA 条目 ${r.fdcId} 缺少营养数值`);
      continue;
    }
    values = { kcal: r.kcal, proteinG: r.proteinG, carbsG: r.carbsG, fatG: r.fatG };
    fdcId = r.fdcId;
    label = `${r.fdcId} ${r.description}`;
  }
  const names = [e.name, ...(e.aliases ?? [])];
  foods.push({
    id: e.id,
    name: e.name,
    aliases: e.aliases ?? [],
    initials: [...new Set(names.map(initialsOf).filter(Boolean))],
    category: e.category,
    basis: 'per100g',
    kcal: Math.round(values.kcal),
    proteinG: round1(values.proteinG),
    carbsG: round1(values.carbsG),
    fatG: round1(values.fatG),
    servings: (e.servings ?? []).map(([l, g]) => ({ label: l, grams: g })),
    fdcId,
    ...(e.note || e.generic ? { note: [e.note, e.generic ? `通用值（${e.generic.from}）` : ''].filter(Boolean).join('；') } : {}),
  });
  rows.push(`${e.name.padEnd(10, '　')}\t${Math.round(values.kcal)} kcal\tP ${round1(values.proteinG)}\t${label}`);
}

console.log(rows.join('\n'));
if (problems.length) {
  console.error(`\n${problems.length} 条没找到：\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const table = FoodTableSchema.parse({
  version: 1,
  source: `USDA FoodData Central，SR Legacy（2018-04）：${SR_LEGACY_URL}；USDA 没有的中式食物用《中国食物成分表》常见值，已在条目里注明`,
  generatedAt: new Date().toISOString().slice(0, 10),
  foods,
});
const byCat = Object.entries(Object.groupBy(table.foods, (f) => f.category)).map(([k, v]) => `${k} ${v!.length}`);
console.log(`\n共 ${table.foods.length} 种（${byCat.join('，')}）；其中 USDA ${table.foods.filter((f) => f.fdcId).length} 种，通用值 ${table.foods.filter((f) => !f.fdcId).length} 种`);
if (!checkOnly) {
  writeFileSync('src/data/foods.json', `${JSON.stringify(table, null, 1)}\n`);
  console.log('已写入 src/data/foods.json');
}
