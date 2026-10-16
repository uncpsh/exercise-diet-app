/**
 * App 端拉取健康数据（SPEC 8.3）：打开 App、回到前台时自动拉；设置页可以手动拉、测试连接。
 * 同步令牌只存在这台设备的 IndexedDB 里，导出备份时会去掉。
 */
import { applySyncedDays, ensureSettings, updateSettings } from '../db';
import { appDefaults } from '../schema/appDefaults';
import { HealthPullResponseSchema } from '../schema/health';
import { deriveDays, pullSince } from '../domain/health';
import { addDays, todayLocal, type IsoDate } from './date';

const TIMEOUT_MS = appDefaults.requests.timeoutMs;
/** 自动拉取的最短间隔 */
const AUTO_INTERVAL_MS = 60_000;

export type SyncError = 'no_token' | 'offline' | 'network' | 'timeout' | 'unauthorized' | 'not_configured' | 'server' | 'bad_response';

export const SYNC_ERROR_TEXT: Record<SyncError, string> = {
  no_token: '还没填同步令牌',
  offline: '现在离线，联网后会自动同步',
  network: '连不上服务器，检查网络后再试',
  timeout: '服务器 15 秒没有响应，稍后再试',
  unauthorized: '令牌不对：和 Vercel 里设置的 SYNC_TOKEN 不一致',
  not_configured: '服务器还没配置好同步（见 DEPLOY.md）',
  server: '服务器出错了，稍后再试',
  bad_response: '服务器返回的数据格式不对',
};

export type SyncResult = { ok: true; days: number; changed: number; lastReceivedAt: number | null } | { ok: false; error: SyncError; detail?: string } | { ok: 'skipped' };

async function request(token: string, since: IsoDate): Promise<{ ok: true; body: unknown } | { ok: false; error: SyncError; detail?: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, error: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`/api/health-sync?since=${since}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: ctrl.signal, cache: 'no-store' });
  } catch (e) {
    return { ok: false, error: (e as Error).name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (res.status === 401) return { ok: false, error: 'unauthorized' };
  if (res.status === 503) return { ok: false, error: 'not_configured', detail: (body as { error?: string } | null)?.error };
  if (!res.ok || body === null) return { ok: false, error: 'server', detail: (body as { error?: string } | null)?.error };
  return { ok: true, body };
}

let inFlight: Promise<SyncResult> | null = null;

/** 拉取并写入本地。force = 手动同步（不受间隔限制）；since 可指定从哪天开始拉 */
export function syncHealth(opts: { force?: boolean; since?: IsoDate; now?: number } = {}): Promise<SyncResult> {
  inFlight ??= run(opts).finally(() => (inFlight = null));
  return inFlight;
}

async function run({ force = false, since, now = Date.now() }: { force?: boolean; since?: IsoDate; now?: number }): Promise<SyncResult> {
  const settings = await ensureSettings();
  const { token, lastPulledAt, lastReceivedAt } = settings.sync;
  if (!token) return force ? { ok: false, error: 'no_token' } : { ok: 'skipped' };
  if (!force && lastPulledAt !== null && now - lastPulledAt < AUTO_INTERVAL_MS && lastPulledAt <= now) return { ok: 'skipped' };

  const from = since ?? pullSince(lastPulledAt, now, appDefaults.health);
  const r = await request(token, from);
  if (!r.ok) return r;
  const parsed = HealthPullResponseSchema.safeParse(r.body);
  if (!parsed.success) return { ok: false, error: 'bad_response' };

  const derived = deriveDays(parsed.data.days, appDefaults.health, now);
  const changed = await applySyncedDays(derived, now);
  const received = Math.max(lastReceivedAt ?? 0, parsed.data.lastReceivedAt ?? 0) || null;
  const latest = await ensureSettings();
  await updateSettings({ sync: { ...latest.sync, lastPulledAt: now, lastReceivedAt: received } });
  return { ok: true, days: parsed.data.days.length, changed, lastReceivedAt: received };
}

/** 设置页「测试连接」：用输入框里的令牌试一次，不写入数据 */
export async function testSyncConnection(token: string): Promise<{ ok: true; lastReceivedAt: number | null } | { ok: false; error: SyncError; detail?: string }> {
  if (!token.trim()) return { ok: false, error: 'no_token' };
  const r = await request(token.trim(), addDays(todayLocal(), -7));
  if (!r.ok) return r;
  const parsed = HealthPullResponseSchema.safeParse(r.body);
  if (!parsed.success) return { ok: false, error: 'bad_response' };
  return { ok: true, lastReceivedAt: parsed.data.lastReceivedAt };
}
