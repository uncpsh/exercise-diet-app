/**
 * 健康数据同步（SPEC 第 8.2 节）：iPhone 快捷指令 POST 原始样本，App GET 拉取。
 *
 * - 鉴权：请求头 Authorization: Bearer <SYNC_TOKEN>，不对返回 401
 * - 存储：Upstash Redis（Vercel 市场一键添加，免费额度够个人用），每天一个 key，90 天后自动过期
 * - 按「发送那天的本地日期」upsert：同一项整组替换，重复发送不会重复
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { HealthDayRecordSchema, HealthSyncPayloadSchema, mergeDayRecord, toDayRecord, type HealthDayRecord, type HealthPullResponse } from '../../src/schema/health.js';

export const RETENTION_DAYS = 90;
const KEY_PREFIX = 'health:day:';

export interface HealthEnv {
  SYNC_TOKEN?: string;
  /** Vercel 市场的 Upstash 集成会自动设置其中一组 */
  KV_REST_API_URL?: string;
  KV_REST_API_TOKEN?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  /** 本地开发用：memory = 存在内存里（重启就没了） */
  HEALTH_STORE?: string;
}

export interface HealthStore {
  get(dates: string[]): Promise<(HealthDayRecord | null)[]>;
  put(record: HealthDayRecord, ttlSeconds: number): Promise<void>;
}

type ErrorCode = 'unauthorized' | 'bad_request' | 'not_configured' | 'storage_error';
export interface HealthResult {
  status: 200 | 400 | 401 | 405 | 502 | 503;
  body: unknown;
}

const fail = (status: HealthResult['status'], code: ErrorCode, error: string, details?: string[]): HealthResult => ({
  status,
  body: details ? { error, code, details } : { error, code },
});

// ---------------- 存储 ----------------

const memory = new Map<string, { record: HealthDayRecord; expiresAt: number }>();

export function memoryStore(now: () => number = Date.now): HealthStore {
  return {
    async get(dates) {
      return dates.map((d) => {
        const hit = memory.get(d);
        return hit && hit.expiresAt > now() ? hit.record : null;
      });
    },
    async put(record, ttlSeconds) {
      memory.set(record.date, { record, expiresAt: now() + ttlSeconds * 1000 });
    },
  };
}

/** 测试用：清空内存存储 */
export function resetMemoryStore(): void {
  memory.clear();
}

/** Upstash Redis 的 REST 接口：POST 一个命令数组，返回 { result } 或 { error } */
export function upstashStore(url: string, token: string, fetchImpl: typeof fetch = fetch): HealthStore {
  const command = async (cmd: (string | number)[]): Promise<unknown> => {
    const res = await fetchImpl(url.replace(/\/$/, ''), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(cmd),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!res.ok || json.error) throw new Error(json.error ?? `Upstash HTTP ${res.status}`);
    return json.result;
  };
  return {
    async get(dates) {
      if (dates.length === 0) return [];
      const raw = (await command(['MGET', ...dates.map((d) => KEY_PREFIX + d)])) as (string | null)[];
      return raw.map((s) => {
        if (!s) return null;
        const parsed = HealthDayRecordSchema.safeParse(JSON.parse(s));
        return parsed.success ? parsed.data : null;
      });
    },
    async put(record, ttlSeconds) {
      await command(['SET', KEY_PREFIX + record.date, JSON.stringify(record), 'EX', ttlSeconds]);
    },
  };
}

export function storeFromEnv(env: HealthEnv): HealthStore | null {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return upstashStore(url, token);
  if (env.HEALTH_STORE === 'memory') return memoryStore();
  return null;
}

// ---------------- 鉴权 ----------------

/** 先各自取哈希再比较，长度一致、耗时恒定，不会通过响应时间泄露令牌 */
export function tokenMatches(header: string | null, expected: string): boolean {
  const given = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? '')?.[1]?.trim() ?? '';
  if (!given) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

// ---------------- 日期 ----------------

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** since..（今天 + 1，照顾比 UTC 早一天的时区），最多 90 天 */
export function datesSince(since: string, now: number): string[] {
  const last = dayMs(isoDay(now)) + DAY;
  const first = Math.max(dayMs(since), last - (RETENTION_DAYS + 1) * DAY);
  const out: string[] = [];
  for (let t = first; t <= last; t += DAY) out.push(isoDay(t));
  return out;
}

const SinceSchema = z.iso.date();

// ---------------- 处理请求 ----------------

export interface HealthDeps {
  env: HealthEnv;
  store?: HealthStore | null;
  now?: () => number;
}

function guard(request: Request, deps: HealthDeps): { store: HealthStore } | HealthResult {
  const token = deps.env.SYNC_TOKEN?.trim();
  const store = deps.store === undefined ? storeFromEnv(deps.env) : deps.store;
  if (!token || !store) {
    const missing = [!token && 'SYNC_TOKEN', !store && '存储（Upstash Redis）'].filter(Boolean).join('、');
    return fail(503, 'not_configured', `服务器还没配置好：缺少 ${missing}，见 DEPLOY.md`);
  }
  if (!tokenMatches(request.headers.get('authorization'), token)) {
    return fail(401, 'unauthorized', '令牌不对：检查快捷指令或设置页里填的同步令牌');
  }
  return { store };
}

const issueLines = (error: z.ZodError) =>
  error.issues.slice(0, 10).map((i) => (i.path.length ? `${i.path.join('.')}：${i.message}` : i.message));

export async function handlePost(request: Request, deps: HealthDeps): Promise<HealthResult> {
  const g = guard(request, deps);
  if ('status' in g) return g;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return fail(400, 'bad_request', '内容不是有效的 JSON：检查快捷指令里「获取 URL 内容」的「请求体」是否选了 JSON');
  }
  const parsed = HealthSyncPayloadSchema.safeParse(json);
  if (!parsed.success) {
    // 快捷指令的通知里只显示 error，所以把前几条原因也写进去
    const lines = issueLines(parsed.error);
    return fail(400, 'bad_request', `数据格式不对：${lines.slice(0, 3).join('；')}`, lines);
  }

  const now = deps.now?.() ?? Date.now();
  const incoming = toDayRecord(parsed.data, now);
  try {
    const [existing] = await g.store.get([incoming.date]);
    const merged = mergeDayRecord(existing ?? null, incoming);
    await g.store.put(merged, RETENTION_DAYS * 86_400);
    const counts = Object.fromEntries((['sleep', 'steps', 'restingHeartRate', 'hrv'] as const).filter((k) => incoming[k]).map((k) => [k, incoming[k]!.length]));
    return { status: 200, body: { ok: true, date: merged.date, saved: counts } };
  } catch (e) {
    return fail(502, 'storage_error', `存储失败：${e instanceof Error ? e.message : String(e)}`);
  }
}

export async function handleGet(request: Request, deps: HealthDeps): Promise<HealthResult> {
  const g = guard(request, deps);
  if ('status' in g) return g;
  const now = deps.now?.() ?? Date.now();
  const sinceRaw = new URL(request.url).searchParams.get('since') ?? isoDay(now - 30 * DAY);
  const since = SinceSchema.safeParse(sinceRaw);
  if (!since.success) return fail(400, 'bad_request', 'since 要是日期，格式 YYYY-MM-DD');
  try {
    const dates = datesSince(since.data, now);
    const days = (await g.store.get(dates)).filter((d): d is HealthDayRecord => d !== null);
    const body: HealthPullResponse = { days, lastReceivedAt: days.length ? Math.max(...days.map((d) => d.receivedAt)) : null };
    return { status: 200, body };
  } catch (e) {
    return fail(502, 'storage_error', `读取失败：${e instanceof Error ? e.message : String(e)}`);
  }
}
