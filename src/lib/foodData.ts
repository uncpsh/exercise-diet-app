/**
 * 饮食记录用的数据入口：内置食材表（按需加载）、条码查询（先查个人食物库，再查 /api/barcode）、
 * 读营养成分表（/api/estimate-food mode=label）、饮食页快捷栏拍照后交给记一餐页面的照片。
 */
import { db } from '../db';
import { appDefaults } from '../schema/appDefaults';
import type { BuiltinFood } from '../schema/foods';
import type { MyFood } from '../schema/userData';
import { AiError } from './aiClient';

let foodsPromise: Promise<BuiltinFood[]> | null = null;

/** 内置食材表打包在 App 里（离线可用），但只在搜索时才加载，不拖慢首页 */
export function loadBuiltinFoods(): Promise<BuiltinFood[]> {
  foodsPromise ??= import('../data/foods.json').then((m) => (m.default as { foods: BuiltinFood[] }).foods);
  return foodsPromise;
}

// ---------------- 条码 ----------------

export interface BarcodeProduct {
  barcode: string;
  name: string;
  brand: string | null;
  basis: 'per100g' | 'per100ml';
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  serving: { label: string; grams: number } | null;
  complete: boolean;
}

export type BarcodeLookup =
  | { kind: 'mine'; food: MyFood }
  | { kind: 'found'; product: BarcodeProduct }
  /** 查到商品但缺营养数据，或根本没查到 → 引导拍营养成分表 */
  | { kind: 'missing'; name: string | null }
  | { kind: 'error'; message: string };

export async function lookupBarcode(code: string): Promise<BarcodeLookup> {
  // 以前拍过营养成分表、关联过条码的，直接命中（离线也能用）
  const mine = await db.myFoods.where('barcode').equals(code).first();
  if (mine) return { kind: 'mine', food: mine };
  if (navigator.onLine === false) return { kind: 'error', message: '现在离线，查不了条码。可以拍营养成分表（需联网）或手动记录。' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), appDefaults.requests.timeoutMs);
  try {
    const res = await fetch(`/api/barcode?code=${encodeURIComponent(code)}`, { headers: { accept: 'application/json' }, signal: ctrl.signal });
    const body = (await res.json().catch(() => null)) as { found?: boolean; product?: BarcodeProduct; error?: string } | null;
    if (!res.ok || !body) return { kind: 'error', message: body?.error ?? '条码查询服务暂时不可用，可以拍营养成分表或手动记录。' };
    if (!body.found || !body.product) return { kind: 'missing', name: null };
    if (!body.product.complete) return { kind: 'missing', name: body.product.name };
    return { kind: 'found', product: body.product };
  } catch (e) {
    return { kind: 'error', message: (e as Error).name === 'AbortError' ? '条码查询超过 15 秒没有返回，请重试或拍营养成分表。' : '连不上条码查询服务，可以拍营养成分表或手动记录。' };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------- 营养成分表 ----------------

export interface LabelResult {
  productName: string;
  basis: 'per100g' | 'per100ml' | 'perServing';
  servingSize: number | null;
  liquid: boolean;
  energy: { value: number; unit: 'kcal' | 'kJ' };
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export async function readNutritionLabel(image: { base64: string; mediaType: string }): Promise<{ label: LabelResult; note: string }> {
  if (navigator.onLine === false) throw new AiError('现在离线，读营养成分表需要联网。可以先手动记录。', 'offline');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), appDefaults.requests.timeoutMs);
  let res: Response;
  try {
    res = await fetch('/api/estimate-food', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ mode: 'label', image: { data: image.base64, mediaType: image.mediaType } }),
      signal: ctrl.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new AiError('读营养成分表超过 15 秒没有返回，请重试或手动记录。', 'timeout');
    throw new AiError('连不上 AI 服务，请检查网络或手动记录。', 'network');
  } finally {
    clearTimeout(timer);
  }
  const body = (await res.json().catch(() => null)) as { label?: LabelResult; note?: string; error?: string; code?: string } | null;
  if (!res.ok || !body) throw new AiError(body?.error ?? '读营养成分表失败，请手动记录。', body?.code ?? 'ai_error');
  const l = body.label;
  const okNum = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!l || !okNum(l.energy?.value) || !okNum(l.proteinG) || !okNum(l.carbsG) || !okNum(l.fatG) || !['per100g', 'per100ml', 'perServing'].includes(l.basis)) {
    throw new AiError('读出来的内容格式不对，请重拍或手动记录。', 'bad_output');
  }
  return { label: l, note: body.note ?? '' };
}

// ---------------- 快捷栏拍照 → 记一餐页面 ----------------

let pendingPhoto: File | null = null;

/** iOS 只允许在用户点击时打开相机，所以饮食页快捷栏自己放了文件选择框，选好的照片先放这里 */
export function setPendingPhoto(file: File | null): void {
  pendingPhoto = file;
}

export function takePendingPhoto(): File | null {
  const f = pendingPhoto;
  pendingPhoto = null;
  return f;
}
