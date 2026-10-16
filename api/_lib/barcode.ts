/**
 * 条码查询：代理 Open Food Facts 公开 API（不需要 key）。
 * 按 OFF 的要求带上标识自己的 User-Agent；同一条码的结果让 Vercel CDN 缓存一天，减少对 OFF 的请求。
 */
import { z } from 'zod';

export const OFF_API = 'https://world.openfoodfacts.org/api/v2/product';
const FIELDS = 'code,product_name,product_name_zh,generic_name,brands,quantity,product_quantity_unit,serving_size,serving_quantity,nutrition_data_per,nutriments';

export interface BarcodeEnv {
  /** 选填：写在 User-Agent 里的联系方式（OFF 建议提供），如邮箱 */
  OFF_CONTACT?: string;
}

export const BarcodeProductSchema = z.strictObject({
  barcode: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  basis: z.enum(['per100g', 'per100ml']),
  kcal: z.number().nonnegative().nullable(),
  proteinG: z.number().nonnegative().nullable(),
  carbsG: z.number().nonnegative().nullable(),
  fatG: z.number().nonnegative().nullable(),
  /** 每份，如 { label: '1 瓶（330ml）', grams: 330 } */
  serving: z.strictObject({ label: z.string(), grams: z.number().positive() }).nullable(),
  /** 热量和三大营养素都有 → true；缺数据时引导拍营养成分表 */
  complete: z.boolean(),
});
export type BarcodeProduct = z.output<typeof BarcodeProductSchema>;

export type BarcodeResult =
  | { status: 200; body: { found: true; product: BarcodeProduct }; cacheSeconds: number }
  | { status: 200; body: { found: false }; cacheSeconds: number }
  | { status: 400 | 502 | 504; body: { error: string; code: 'bad_request' | 'upstream' | 'timeout' }; cacheSeconds: 0 };

export function isValidBarcode(code: string): boolean {
  return /^\d{6,14}$/.test(code);
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number.parseFloat(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);

/** OFF 的商品数据 → 我们的格式；没有每 100 的数据但有每份数据时换算成每 100 */
export function normalizeProduct(code: string, p: Record<string, unknown>): BarcodeProduct {
  const n = (p.nutriments ?? {}) as Record<string, unknown>;
  const qty = `${String(p.quantity ?? '')} ${String(p.product_quantity_unit ?? '')} ${String(p.serving_size ?? '')}`.toLowerCase();
  const liquid = String(p.nutrition_data_per ?? '').includes('ml') || /\d\s*(ml|毫升|l\b|升)/.test(qty);
  const servingGrams = num(p.serving_quantity);

  const per100 = (key: string) => num(n[`${key}_100g`]);
  const perServing = (key: string) => num(n[`${key}_serving`]);
  let kcal = per100('energy-kcal');
  if (kcal === null) {
    const kj = per100('energy-kj') ?? per100('energy');
    if (kj !== null) kcal = kj / 4.184;
  }
  let protein = per100('proteins');
  let carbs = per100('carbohydrates');
  let fat = per100('fat');
  // 只有每份数据时，用每份克数换算
  if (kcal === null && servingGrams) {
    const sKcal = perServing('energy-kcal') ?? (perServing('energy-kj') !== null ? perServing('energy-kj')! / 4.184 : null);
    if (sKcal !== null) {
      const f = 100 / servingGrams;
      kcal = sKcal * f;
      protein ??= perServing('proteins') !== null ? perServing('proteins')! * f : null;
      carbs ??= perServing('carbohydrates') !== null ? perServing('carbohydrates')! * f : null;
      fat ??= perServing('fat') !== null ? perServing('fat')! * f : null;
    }
  }
  const name = [p.product_name_zh, p.product_name, p.generic_name].find((x) => typeof x === 'string' && x.trim()) as string | undefined;
  const brand = typeof p.brands === 'string' && p.brands.trim() ? p.brands.split(',')[0]!.trim() : null;
  const servingLabel = typeof p.serving_size === 'string' && p.serving_size.trim() ? `1 份（${p.serving_size.trim()}）` : null;
  return {
    barcode: code,
    name: name?.trim() || brand || `条码 ${code}`,
    brand,
    basis: liquid ? 'per100ml' : 'per100g',
    kcal: kcal === null ? null : Math.round(kcal),
    proteinG: round1(protein),
    carbsG: round1(carbs),
    fatG: round1(fat),
    serving: servingGrams ? { label: servingLabel ?? `1 份（${servingGrams} ${liquid ? 'ml' : 'g'}）`, grams: servingGrams } : null,
    complete: kcal !== null && protein !== null && carbs !== null && fat !== null,
  };
}

export async function lookupBarcode(code: string, env: BarcodeEnv, fetchImpl: typeof fetch = fetch): Promise<BarcodeResult> {
  if (!isValidBarcode(code)) return { status: 400, body: { code: 'bad_request', error: '条码应该是 6–14 位数字' }, cacheSeconds: 0 };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetchImpl(`${OFF_API}/${code}?fields=${FIELDS}`, {
      headers: { 'User-Agent': `TrainingDietPWA/1.0 (personal use${env.OFF_CONTACT ? `; ${env.OFF_CONTACT}` : ''})`, Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (res.status === 404) return { status: 200, body: { found: false }, cacheSeconds: 3600 };
    if (!res.ok) return { status: 502, body: { code: 'upstream', error: `条码数据库暂时不可用（${res.status}），请拍营养成分表或手动记录` }, cacheSeconds: 0 };
    const data = (await res.json()) as { status?: number; product?: Record<string, unknown> };
    if (data.status !== 1 || !data.product) return { status: 200, body: { found: false }, cacheSeconds: 3600 };
    return { status: 200, body: { found: true, product: normalizeProduct(code, data.product) }, cacheSeconds: 86_400 };
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { status: 504, body: { code: 'timeout', error: '条码查询超时，请重试或拍营养成分表' }, cacheSeconds: 0 };
    return { status: 502, body: { code: 'upstream', error: '连不上条码数据库，请拍营养成分表或手动记录' }, cacheSeconds: 0 };
  } finally {
    clearTimeout(timer);
  }
}
