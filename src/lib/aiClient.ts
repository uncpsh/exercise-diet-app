/** 前端调用 /api/estimate-food。key 只在服务器上；这里只发图片或文字。 */
import type { FoodItem } from '../schema/userData';

export const AI_TIMEOUT_MS = 15_000;

export type AiStatus = 'ready' | 'not_configured' | 'offline' | 'unavailable';

export async function fetchAiStatus(): Promise<AiStatus> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch('/api/estimate-food', { headers: { accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return 'unavailable';
    const body = (await res.json()) as { configured?: boolean };
    return body.configured ? 'ready' : 'not_configured';
  } catch {
    return navigator.onLine === false ? 'offline' : 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}

export class AiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
  }
}

export type EstimatedItem = Omit<FoodItem, 'id' | 'servings' | 'source' | 'myFoodId'>;

export async function estimateFood(input: { image?: { base64: string; mediaType: string }; text?: string }): Promise<{ items: EstimatedItem[]; note: string }> {
  if (navigator.onLine === false) throw new AiError('现在离线，AI 估算需要联网。可以先手动记录。', 'offline');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch('/api/estimate-food', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ image: input.image ? { data: input.image.base64, mediaType: input.image.mediaType } : undefined, text: input.text || undefined }),
      signal: ctrl.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new AiError('AI 估算超过 15 秒没有返回，请重试或手动记录。', 'timeout');
    throw new AiError('连不上 AI 估算服务，请检查网络或手动记录。', 'network');
  } finally {
    clearTimeout(timer);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new AiError('AI 估算服务暂时不可用，请手动记录。', 'unavailable');
  }
  if (!res.ok) {
    const b = body as { error?: string; code?: string };
    throw new AiError(b.error ?? 'AI 估算失败，请手动记录。', b.code ?? 'ai_error');
  }
  const ok = body as { items?: unknown; note?: unknown };
  if (!Array.isArray(ok.items)) throw new AiError('AI 返回的内容格式不对，请手动记录。', 'bad_output');
  const items: EstimatedItem[] = [];
  for (const raw of ok.items as Record<string, unknown>[]) {
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
    const kcal = num(raw.kcal);
    const proteinG = num(raw.proteinG);
    const carbsG = num(raw.carbsG);
    const fatG = num(raw.fatG);
    if (typeof raw.name !== 'string' || kcal === null || proteinG === null || carbsG === null || fatG === null) {
      throw new AiError('AI 返回的内容格式不对，请手动记录。', 'bad_output');
    }
    const confidence = raw.confidence === 'high' || raw.confidence === 'medium' || raw.confidence === 'low' ? raw.confidence : null;
    // 估算克数是第二版新增的；接口还没返回时为 null
    const grams = num(raw.grams);
    items.push({ name: raw.name, portion: typeof raw.portion === 'string' ? raw.portion : '', grams, kcal, proteinG, carbsG, fatG, confidence });
  }
  return { items, note: typeof ok.note === 'string' ? ok.note : '' };
}
