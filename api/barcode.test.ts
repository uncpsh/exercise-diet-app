/** 条码查询：全部用假的 fetch，不会请求 Open Food Facts */
import { describe, expect, it, vi } from 'vitest';
import { lookupBarcode, normalizeProduct } from './_lib/barcode';

const cola = {
  code: '6901939621257',
  product_name_zh: '可口可乐',
  brands: 'Coca cola, 可口可乐',
  quantity: '330ml',
  nutrition_data_per: '100ml',
  serving_size: '330 ml',
  serving_quantity: 330,
  nutriments: { 'energy-kcal_100g': 43, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0 },
};

const fakeFetch = (status: number, body: unknown) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

describe('条码查询', () => {
  it('命中：返回每 100 ml 的营养和每份', async () => {
    const f = fakeFetch(200, { status: 1, product: cola });
    const r = await lookupBarcode('6901939621257', { OFF_CONTACT: 'me@example.com' }, f as unknown as typeof fetch);
    expect(r).toMatchObject({ status: 200, cacheSeconds: 86_400 });
    expect(r.body).toEqual({
      found: true,
      product: { barcode: '6901939621257', name: '可口可乐', brand: 'Coca cola', basis: 'per100ml', kcal: 43, proteinG: 0, carbsG: 10.6, fatG: 0, serving: { label: '1 份（330 ml）', grams: 330 }, complete: true },
    });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toContain('/api/v2/product/6901939621257');
    expect((init!.headers as Record<string, string>)['User-Agent']).toBe('TrainingDietPWA/1.0 (personal use; me@example.com)');
  });

  it('没查到（404 或 status 0）→ found: false，引导拍营养成分表', async () => {
    expect((await lookupBarcode('6900000000001', {}, fakeFetch(404, { status: 0 }) as unknown as typeof fetch)).body).toEqual({ found: false });
    expect((await lookupBarcode('6900000000001', {}, fakeFetch(200, { status: 0, status_verbose: 'product not found' }) as unknown as typeof fetch)).body).toEqual({ found: false });
  });

  it('条码格式不对 → 400，不发请求', async () => {
    const f = fakeFetch(200, {});
    expect((await lookupBarcode('12ab', {}, f as unknown as typeof fetch)).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  it('上游出错 / 超时 → 明确的错误', async () => {
    expect((await lookupBarcode('6901939621257', {}, fakeFetch(503, {}) as unknown as typeof fetch)).body).toMatchObject({ code: 'upstream' });
    const abort = vi.fn(async () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    });
    expect(await lookupBarcode('6901939621257', {}, abort as unknown as typeof fetch)).toMatchObject({ status: 504, body: { code: 'timeout' } });
  });

  it('只有 kJ、只有每份数据时换算；缺营养素标记为不完整', () => {
    const kjOnly = normalizeProduct('1', { product_name: 'Oat bar', nutriments: { 'energy-kj_100g': 1674, proteins_100g: 8, carbohydrates_100g: 60, fat_100g: 15 } });
    expect([kjOnly.kcal, kjOnly.basis, kjOnly.complete]).toEqual([400, 'per100g', true]);
    const servingOnly = normalizeProduct('2', { product_name: '蛋白粉', serving_quantity: 30, nutriments: { 'energy-kcal_serving': 120, proteins_serving: 24, carbohydrates_serving: 3, fat_serving: 1.5 } });
    expect(servingOnly).toMatchObject({ kcal: 400, proteinG: 80, carbsG: 10, fatG: 5, complete: true });
    const missing = normalizeProduct('3', { product_name: '某饼干', nutriments: { 'energy-kcal_100g': 480 } });
    expect([missing.complete, missing.proteinG]).toEqual([false, null]);
    expect(normalizeProduct('4', { brands: '某牌', nutriments: {} }).name).toBe('某牌');
  });
});
