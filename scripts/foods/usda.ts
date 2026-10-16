/**
 * 读取 USDA FoodData Central「SR Legacy」公开数据（不需要 API key）。
 * 第一次运行时下载到 .cache/usda/（不进仓库），之后用缓存。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

export const SR_LEGACY_URL = 'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_json_2018-04.zip';
const DIR = '.cache/usda';
const JSON_FILE = `${DIR}/FoodData_Central_sr_legacy_food_json_2018-04.json`;
const INDEX_FILE = `${DIR}/sr_index.json`;

export interface UsdaFood {
  fdcId: number;
  description: string;
  category: string;
  /** 每 100 g */
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  portions: { label: string; grams: number }[];
}

async function download() {
  mkdirSync(DIR, { recursive: true });
  console.log(`下载 ${SR_LEGACY_URL} …`);
  const res = await fetch(SR_LEGACY_URL);
  if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`);
  writeFileSync(`${DIR}/sr_legacy.zip`, Buffer.from(await res.arrayBuffer()));
  execFileSync('unzip', ['-o', '-q', `${DIR}/sr_legacy.zip`, '-d', DIR]);
}

interface RawNutrient {
  nutrient: { number: string };
  amount?: number;
}
interface RawFood {
  fdcId: number;
  description: string;
  foodCategory?: { description: string };
  foodNutrients: RawNutrient[];
  foodPortions?: { gramWeight: number; amount?: number; modifier?: string; measureUnit?: { name?: string } }[];
}

export async function loadUsda(): Promise<UsdaFood[]> {
  if (existsSync(INDEX_FILE)) return JSON.parse(readFileSync(INDEX_FILE, 'utf8')) as UsdaFood[];
  if (!existsSync(JSON_FILE)) await download();
  const raw = JSON.parse(readFileSync(JSON_FILE, 'utf8')) as { SRLegacyFoods: RawFood[] };
  // 营养素编号：208 能量 kcal、203 蛋白质、205 碳水（差减法）、204 脂肪
  const pick = (f: RawFood, num: string) => f.foodNutrients.find((n) => n.nutrient.number === num)?.amount ?? null;
  const index: UsdaFood[] = raw.SRLegacyFoods.map((f) => ({
    fdcId: f.fdcId,
    description: f.description,
    category: f.foodCategory?.description ?? '',
    kcal: pick(f, '208'),
    proteinG: pick(f, '203'),
    carbsG: pick(f, '205'),
    fatG: pick(f, '204'),
    portions: (f.foodPortions ?? [])
      .filter((p) => p.gramWeight > 0)
      .map((p) => ({ label: [p.amount, p.modifier ?? p.measureUnit?.name].filter(Boolean).join(' '), grams: p.gramWeight })),
  }));
  writeFileSync(INDEX_FILE, JSON.stringify(index));
  return index;
}
