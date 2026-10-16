/** SPEC 第 11 节：后端令牌错误 401；格式错误 400；同一日期重复发送不重复；部分字段缺失可保存 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { datesSince, handleGet, handlePost, memoryStore, resetMemoryStore, storeFromEnv, tokenMatches, upstashStore } from './_lib/healthSync.js';

const TOKEN = 'test-token-0123456789abcdef';
const NOW = Date.parse('2026-10-16T07:05:30+08:00');
const deps = { env: { SYNC_TOKEN: TOKEN }, store: memoryStore(() => NOW), now: () => NOW };

const post = (body: unknown, token = TOKEN) =>
  handlePost(
    new Request('http://x/api/health-sync', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    deps,
  );
const get = (since: string | null, token = TOKEN) =>
  handleGet(new Request(`http://x/api/health-sync${since ? `?since=${since}` : ''}`, { headers: { authorization: `Bearer ${token}` } }), deps);

const night = {
  sentAt: '2026-10-16T07:05:12+08:00',
  sleep: [
    { start: '2026-10-15T23:10:00+08:00', end: '2026-10-16T02:00:00+08:00', value: '核心睡眠' },
    { start: '2026-10-16T02:00:00+08:00', end: '2026-10-16T03:00:00+08:00', value: '深度睡眠' },
  ],
  steps: [{ start: '2026-10-16T00:00:00+08:00', end: '2026-10-16T07:05:00+08:00', value: '812' }],
};

beforeEach(() => resetMemoryStore());

describe('/api/health-sync 鉴权与格式', () => {
  it('令牌错误或没带 → 401', async () => {
    expect((await post(night, 'wrong')).status).toBe(401);
    expect((await get(null, '')).status).toBe(401);
    const r = await handlePost(new Request('http://x', { method: 'POST', body: '{}' }), deps);
    expect(r).toMatchObject({ status: 401, body: { code: 'unauthorized' } });
  });

  it('令牌比较：大小写敏感，Bearer 前缀不分大小写', () => {
    expect(tokenMatches(`bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(tokenMatches(`Bearer ${TOKEN.toUpperCase()}`, TOKEN)).toBe(false);
    expect(tokenMatches(TOKEN, TOKEN)).toBe(false);
    expect(tokenMatches(null, TOKEN)).toBe(false);
  });

  it('服务器没配 SYNC_TOKEN 或存储 → 503，说清缺什么', async () => {
    const r = await handlePost(new Request('http://x', { method: 'POST', body: '{}' }), { env: {}, store: null });
    expect(r.status).toBe(503);
    expect((r.body as { error: string }).error).toContain('SYNC_TOKEN');
    expect((r.body as { error: string }).error).toContain('Upstash');
  });

  it('格式错误 → 400 和清楚的错误信息', async () => {
    expect(await post('not json')).toMatchObject({ status: 400, body: { code: 'bad_request', error: expect.stringContaining('JSON') } });
    const r = await post({ sentAt: '2026-10-16 07:05', sleep: [{ start: 'x', end: '2026-10-16T03:00:00+08:00', value: 'deep' }] });
    expect(r.status).toBe(400);
    const details = (r.body as { details: string[] }).details;
    expect(details.some((d) => d.startsWith('sentAt：') && d.includes('ISO 8601'))).toBe(true);
    expect(details.some((d) => d.startsWith('sleep.0.start：'))).toBe(true);
    expect((r.body as { error: string }).error).toMatch(/^数据格式不对：sentAt：/);
    expect((await post({ sentAt: night.sentAt })).status).toBe(400); // 一项数据都没有
  });
});

describe('/api/health-sync 保存与拉取', () => {
  it('保存后能拉取；样本按发送那天的本地日期存', async () => {
    expect(await post(night)).toMatchObject({ status: 200, body: { ok: true, date: '2026-10-16', saved: { sleep: 2, steps: 1 } } });
    const r = await get('2026-10-10');
    expect(r.status).toBe(200);
    const body = r.body as { days: { date: string; steps: { value: number }[]; sleep: { stage: string }[] }[]; lastReceivedAt: number };
    expect(body.days).toHaveLength(1);
    expect(body.days[0]).toMatchObject({ date: '2026-10-16', steps: [{ value: 812 }], sleep: [{ stage: 'core' }, { stage: 'deep' }] });
    expect(body.lastReceivedAt).toBe(NOW);
  });

  it('同一日期重复发送不重复：同一项整组替换', async () => {
    await post(night);
    await post(night);
    await post({ ...night, steps: [{ ...night.steps[0]!, value: 2400 }] });
    const day = ((await get('2026-10-16')).body as { days: { sleep: unknown[]; steps: { value: number }[] }[] }).days;
    expect(day).toHaveLength(1);
    expect(day[0]!.sleep).toHaveLength(2);
    expect(day[0]!.steps).toEqual([expect.objectContaining({ value: 2400 })]);
  });

  it('部分字段缺失可保存，之前发过的项保留；空文字当作没发', async () => {
    await post(night);
    const r = await post({ sentAt: '2026-10-16T08:00:00+08:00', restingHeartRate: [{ start: '2026-10-16T07:00:00+08:00', end: '2026-10-16T07:00:00+08:00', value: '52 次/分' }], hrv: '' });
    expect(r).toMatchObject({ status: 200, body: { saved: { restingHeartRate: 1 } } });
    const day = ((await get('2026-10-16')).body as { days: Record<string, unknown>[] }).days[0]!;
    expect(day.sleep).toHaveLength(2);
    expect(day.restingHeartRate).toEqual([expect.objectContaining({ value: 52 })]);
    expect(day.hrv).toBeUndefined();
  });

  it('只有一个样本时快捷指令发成单个对象：也能保存', async () => {
    const r = await post({ sentAt: night.sentAt, restingHeartRate: { start: '2026-10-16T06:00:00+08:00', end: '2026-10-16T06:20:00+08:00', value: 52 } });
    expect(r).toMatchObject({ status: 200, body: { saved: { restingHeartRate: 1 } } });
  });

  it('since：只返回这天及以后；格式不对 400；最多 90 天', async () => {
    await post({ ...night, sentAt: '2026-10-14T07:00:00+08:00' });
    await post(night);
    const dates = ((await get('2026-10-15')).body as { days: { date: string }[] }).days.map((d) => d.date);
    expect(dates).toEqual(['2026-10-16']);
    expect((await get('10/15')).status).toBe(400);
    const range = datesSince('2020-01-01', NOW);
    expect(range.length).toBeLessThanOrEqual(92);
    expect(range.at(-1)).toBe('2026-10-16');
    expect(datesSince('2026-10-15', NOW)).toEqual(['2026-10-15', '2026-10-16']);
  });
});

describe('Upstash 存储', () => {
  it('按天 SET 带 90 天过期，MGET 读回', async () => {
    const calls: unknown[] = [];
    const kv = new Map<string, string>();
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const cmd = JSON.parse(String(init!.body)) as string[];
      calls.push(cmd);
      expect((init!.headers as Record<string, string>).authorization).toBe('Bearer kv-token');
      if (cmd[0] === 'SET') kv.set(cmd[1]!, cmd[2]!);
      const result = cmd[0] === 'MGET' ? cmd.slice(1).map((k) => kv.get(k) ?? null) : 'OK';
      return Response.json({ result });
    }) as unknown as typeof fetch;
    const store = upstashStore('https://kv.example.upstash.io/', 'kv-token', fetchImpl);
    const r = await handlePost(
      new Request('http://x', { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(night) }),
      { env: { SYNC_TOKEN: TOKEN }, store, now: () => NOW },
    );
    expect(r.status).toBe(200);
    expect(calls[0]).toEqual(['MGET', 'health:day:2026-10-16']);
    expect(calls[1]).toEqual(['SET', 'health:day:2026-10-16', expect.any(String), 'EX', 90 * 86400]);
    expect((await store.get(['2026-10-16', '2026-10-17']))[1]).toBeNull();
    expect((await store.get(['2026-10-16']))[0]).toMatchObject({ date: '2026-10-16' });
  });

  it('存储出错 → 502；环境变量两种命名都认', async () => {
    const broken = upstashStore('https://kv', 't', (async () => Response.json({ error: 'WRONGPASS' }, { status: 401 })) as unknown as typeof fetch);
    const r = await handleGet(new Request('http://x', { headers: { authorization: `Bearer ${TOKEN}` } }), { env: { SYNC_TOKEN: TOKEN }, store: broken, now: () => NOW });
    expect(r).toMatchObject({ status: 502, body: { code: 'storage_error', error: expect.stringContaining('WRONGPASS') } });
    expect(storeFromEnv({ KV_REST_API_URL: 'https://a', KV_REST_API_TOKEN: 'b' })).not.toBeNull();
    expect(storeFromEnv({ UPSTASH_REDIS_REST_URL: 'https://a', UPSTASH_REDIS_REST_TOKEN: 'b' })).not.toBeNull();
    expect(storeFromEnv({})).toBeNull();
    expect(storeFromEnv({ HEALTH_STORE: 'memory' })).not.toBeNull();
  });
});
