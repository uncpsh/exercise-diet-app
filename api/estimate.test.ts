/** AI 估算接口：全部用假的 Anthropic 客户端，不会真的调用 API */
import { describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { estimateFood, statusBody } from './_lib/estimate.js';

const env = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_MODEL: 'claude-opus-5-5' };

function fakeClient(result: unknown | (() => never)) {
  const parse = vi.fn(async (_params: unknown) => (typeof result === 'function' ? (result as () => never)() : result));
  return { client: () => ({ beta: { messages: { parse } } }) as never, parse };
}

const goodOutput = {
  stop_reason: 'end_turn',
  parsed_output: {
    items: [
      { name: '宫保鸡丁盖饭', portion: '1 份（约 450 g）', grams: 450, kcal: 752.4, protein_g: 31.26, carbs_g: 96, fat_g: 24, confidence: 'medium' },
      { name: '无糖豆浆', portion: '1 杯（约 250 ml）', grams: 250, kcal: 80, protein_g: 7, carbs_g: 3, fat_g: 4, confidence: 'high' },
    ],
    note: '按常见做法估算',
  },
};

describe('estimate-food', () => {
  it('未配置 key 或模型 → 503 not_configured，不调用 API', async () => {
    const { client, parse } = fakeClient(goodOutput);
    const r = await estimateFood({ text: '一碗面' }, { ANTHROPIC_MODEL: 'x' }, client);
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ code: 'not_configured' });
    expect(parse).not.toHaveBeenCalled();
    expect(statusBody({})).toEqual({ configured: false, model: null });
    expect(statusBody(env)).toEqual({ configured: true, model: 'claude-opus-5-5' });
  });

  it('请求里既没有照片也没有文字 → 400', async () => {
    const { client } = fakeClient(goodOutput);
    expect((await estimateFood({}, env, client)).status).toBe(400);
    expect((await estimateFood({ image: { data: 'x', mediaType: 'image/bmp' } }, env, client)).status).toBe(400);
  });

  it('文字描述 → 返回整理好的条目', async () => {
    const { client, parse } = fakeClient(goodOutput);
    const r = await estimateFood({ text: '一份宫保鸡丁盖饭 + 一杯无糖豆浆' }, env, client);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        { name: '宫保鸡丁盖饭', portion: '1 份（约 450 g）', grams: 450, kcal: 752, proteinG: 31.3, carbsG: 96, fatG: 24, confidence: 'medium' },
        { name: '无糖豆浆', portion: '1 杯（约 250 ml）', grams: 250, kcal: 80, proteinG: 7, carbsG: 3, fatG: 4, confidence: 'high' },
      ],
      note: '按常见做法估算',
    });
    const params = parse.mock.calls[0]![0] as Record<string, unknown>;
    expect(params.model).toBe('claude-opus-5-5'); // 来自环境变量
    expect(params.fallbacks).toBe('default');
    expect(params.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect((params.output_config as { effort: string }).effort).toBe('low');
  });

  it('照片 → 以 base64 图片块发送；不支持兜底的模型不发 fallbacks', async () => {
    const { client, parse } = fakeClient(goodOutput);
    await estimateFood({ image: { data: 'AAAA', mediaType: 'image/jpeg' } }, { ...env, ANTHROPIC_MODEL: 'claude-haiku-5-5', ANTHROPIC_EFFORT: 'none' }, client);
    const params = parse.mock.calls[0]![0] as { messages: { content: { type: string }[] }[]; fallbacks?: unknown; output_config: Record<string, unknown> };
    expect(params.messages[0]!.content[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
    expect(params.fallbacks).toBeUndefined();
    expect(params.output_config.effort).toBeUndefined();
  });

  it('模型返回格式不对 / 数值不合理 → 502 bad_output，而不是让前端崩溃', async () => {
    expect((await estimateFood({ text: 'x' }, env, fakeClient({ stop_reason: 'end_turn', parsed_output: null }).client)).body).toMatchObject({ code: 'bad_output' });
    const crazy = { stop_reason: 'end_turn', parsed_output: { items: [{ ...goodOutput.parsed_output.items[0], kcal: -5 }], note: '' } };
    expect((await estimateFood({ text: 'x' }, env, fakeClient(crazy).client)).body).toMatchObject({ code: 'bad_output' });
    const thrown = fakeClient(() => {
      throw new SyntaxError('Unexpected token');
    });
    expect((await estimateFood({ text: 'x' }, env, thrown.client)).body).toMatchObject({ code: 'bad_output' });
  });

  it('拒答 / 没有食物 / 超时都给出明确提示', async () => {
    expect((await estimateFood({ text: 'x' }, env, fakeClient({ stop_reason: 'refusal', parsed_output: null }).client)).body).toMatchObject({ code: 'refused' });
    expect((await estimateFood({ text: 'x' }, env, fakeClient({ stop_reason: 'end_turn', parsed_output: { items: [], note: '照片里没有食物' } }).client)).body).toEqual({
      code: 'no_food',
      error: '照片里没有食物',
    });
    const timeout = fakeClient(() => {
      throw new Anthropic.APIConnectionTimeoutError();
    });
    expect(await estimateFood({ text: 'x' }, env, timeout.client)).toMatchObject({ status: 504, body: { code: 'timeout' } });
  });

  it('读营养成分表：按表上原样返回（kJ、每份），并标出是否饮品', async () => {
    const { client, parse } = fakeClient({
      stop_reason: 'end_turn',
      parsed_output: { found: true, product_name: '燕麦饮', basis: 'perServing', serving_size: 250, serving_unit: 'ml', energy_value: 690, energy_unit: 'kJ', protein_g: 8, carbs_g: 12, fat_g: 9, note: '请核对每份毫升数' },
    });
    const r = await estimateFood({ mode: 'label', image: { data: 'AAAA', mediaType: 'image/jpeg' } }, env, client);
    expect(r.body).toEqual({
      label: { productName: '燕麦饮', basis: 'perServing', servingSize: 250, liquid: true, energy: { value: 690, unit: 'kJ' }, proteinG: 8, carbsG: 12, fatG: 9 },
      note: '请核对每份毫升数',
    });
    expect((parse.mock.calls[0]![0] as { system: string }).system).toContain('营养成分表');
  });

  it('读营养成分表：没有照片 → 400；看不清 → no_label', async () => {
    expect((await estimateFood({ mode: 'label', text: 'x' }, env, fakeClient({}).client)).status).toBe(400);
    const unclear = fakeClient({ stop_reason: 'end_turn', parsed_output: { found: false, product_name: '', basis: 'per100g', serving_size: null, serving_unit: null, energy_value: 0, energy_unit: 'kcal', protein_g: 0, carbs_g: 0, fat_g: 0, note: '照片太模糊' } });
    expect((await estimateFood({ mode: 'label', image: { data: 'A', mediaType: 'image/jpeg' } }, env, unclear.client)).body).toEqual({ code: 'no_label', error: '照片太模糊' });
  });
});

