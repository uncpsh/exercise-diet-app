/**
 * 睡眠与手表数据（SPEC 第 8.3、8.4 节）。纯函数：从服务器拉回的原始样本算出每天的值，
 * 合并进本地 healthDaily（手动改过的项不被覆盖），再算睡眠基线、预填和手表提示。
 */
import type { AppDefaults, SleepStage } from '../schema/appDefaults';
import type { HealthDayRecord } from '../schema/health';
import type { HealthDaily } from '../schema/userData';
import { addDays, localTimestamp, todayLocal, type IsoDate } from '../lib/date';

type HealthCfg = AppDefaults['health'];
type Interval = [number, number];

const MIN = 60_000;
const HOUR = 60 * MIN;
/** 两段睡眠间隔不超过 3 小时算同一次睡眠（夜里醒来再睡） */
const SESSION_GAP = 3 * HOUR;

export const localDateOfMs = (ms: number): IsoDate => todayLocal(new Date(ms));

/** 区间并集（重叠或相接的合并），返回按开始时间排序的不重叠区间 */
export function unionIntervals(list: readonly Interval[]): Interval[] {
  const sorted = list.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [s, e] of sorted) {
    const last = out.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

const totalMs = (list: readonly Interval[]) => list.reduce((s, [a, b]) => s + (b - a), 0);
const clip = (list: readonly Interval[], [from, to]: Interval): Interval[] =>
  list.map(([s, e]): Interval => [Math.max(s, from), Math.min(e, to)]).filter(([s, e]) => e > s);
/** a 减去 b 覆盖的部分 */
function subtract(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  let rest: Interval[] = [...a];
  for (const [bs, be] of b) {
    rest = rest.flatMap(([s, e]): Interval[] => {
      if (be <= s || bs >= e) return [[s, e]];
      return ([[s, bs], [be, e]] as Interval[]).filter(([x, y]) => y > x);
    });
  }
  return rest;
}
const toMinutes = (ms: number) => Math.round(ms / MIN);

export type SleepSummary = NonNullable<HealthDaily['sleep']>;
type SleepSample = NonNullable<HealthDayRecord['sleep']>[number];

/**
 * 从睡眠分段算每晚的实际睡眠，归到起床那天。
 * - 实际睡眠 = 计入的分段（默认核心 / 深睡 / REM / 未细分睡眠）的并集，不含卧床和清醒，重叠只算一次
 * - 间隔 ≤ 3 小时的睡眠算同一晚；同一天有几段（例如午睡）时取最长的那段当「昨晚」
 */
export function sleepByWakeDate(samples: readonly SleepSample[], counted: readonly SleepStage[], now: number): Map<IsoDate, SleepSummary> {
  const byStage = (stages: readonly string[]) => unionIntervals(samples.filter((x) => stages.includes(x.stage)).map((x): Interval => [x.start, x.end]));
  const asleep = byStage(counted);

  const sessions: Interval[][] = [];
  for (const iv of asleep) {
    const cur = sessions.at(-1);
    if (cur && iv[0] - cur.at(-1)![1] <= SESSION_GAP) cur.push(iv);
    else sessions.push([iv]);
  }

  const detailed = counted.filter((s) => s !== 'asleep');
  const result = new Map<IsoDate, SleepSummary>();
  for (const parts of sessions) {
    const span: Interval = [parts[0]![0], parts.at(-1)![1]];
    const date = localDateOfMs(span[1]);
    const minutes = toMinutes(totalMs(parts));
    const prev = result.get(date);
    if (prev && prev.minutes >= minutes) continue;
    const stage = (s: SleepStage) => toMinutes(totalMs(clip(byStage([s]), span)));
    result.set(date, {
      minutes,
      start: span[0],
      end: span[1],
      stages: {
        core: stage('core'),
        deep: stage('deep'),
        rem: stage('rem'),
        // 有细分时「未细分睡眠」只算没被细分覆盖的部分（例如 iPhone 和手表同时记录）
        asleep: counted.includes('asleep') ? toMinutes(totalMs(subtract(clip(byStage(['asleep']), span), byStage(detailed)))) : 0,
        awake: stage('awake'),
        inBed: stage('inBed'),
      },
      source: 'watch',
      updatedAt: now,
    });
  }
  return result;
}

/** 一天里从同步数据算出来的各项（缺的项不出现） */
export interface SyncedDay {
  sleep?: SleepSummary;
  steps?: NonNullable<HealthDaily['steps']>;
  restingHr?: NonNullable<HealthDaily['restingHr']>;
  hrv?: NonNullable<HealthDaily['hrv']>;
}

const dedupe = <T extends { start: number; end: number }>(list: readonly T[], key: (x: T) => string) => [...new Map(list.map((x) => [key(x), x])).values()];

/**
 * 服务器的按天记录 → 每天的值。
 * - 睡眠：所有记录的分段合在一起算（重复发送的分段去重），归到起床那天
 * - 步数：快捷指令按天汇总后发送；同一天取几次同步里最大的那个（白天步数会涨，全天总数最大）
 * - 静息心率：每次同步里最新的那个值，记在同步那天
 * - HRV：入睡到起床之间样本的平均；那天没有睡眠数据时用前一天 18:00 到当天 12:00 的样本
 */
export function deriveDays(records: readonly HealthDayRecord[], cfg: HealthCfg, now: number): Map<IsoDate, SyncedDay> {
  const days = new Map<IsoDate, SyncedDay>();
  const day = (d: IsoDate) => days.get(d) ?? (days.set(d, {}), days.get(d)!);
  const byReceived = [...records].sort((a, b) => a.receivedAt - b.receivedAt);

  const sleepSamples = dedupe(records.flatMap((r) => r.sleep ?? []), (x) => `${x.start}|${x.end}|${x.stage}`);
  const sleep = sleepByWakeDate(sleepSamples, cfg.sleepStagesCounted, now);
  for (const [d, s] of sleep) day(d).sleep = s;

  for (const r of byReceived) {
    if (!r.steps?.length) continue;
    const perDate = new Map<IsoDate, { count: number; asOf: number }>();
    for (const x of r.steps) {
      const d = localDateOfMs(x.start);
      const cur = perDate.get(d) ?? { count: 0, asOf: 0 };
      perDate.set(d, { count: cur.count + x.value, asOf: Math.max(cur.asOf, Math.min(x.end, r.sentAt)) });
    }
    for (const [d, v] of perDate) {
      // 一天的步数只会越走越多：取几次同步里最大的那个，查询窗口只覆盖半天的那次不会把全天总数改小
      const prev = day(d).steps;
      if (prev && prev.count > Math.round(v.count)) continue;
      day(d).steps = { count: Math.round(v.count), asOf: v.asOf, source: 'watch', updatedAt: now };
    }
  }

  for (const r of byReceived) {
    const latest = [...(r.restingHeartRate ?? [])].sort((a, b) => b.end - a.end)[0];
    if (latest) day(r.date).restingHr = { bpm: Math.round(latest.value), at: latest.end, source: 'watch', updatedAt: now };
  }

  const hrvSamples = dedupe(records.flatMap((r) => r.hrv ?? []), (x) => `${x.start}|${x.value}`);
  const hrvDates = new Set([...hrvSamples.map((x) => localDateOfMs(x.start)), ...hrvSamples.map((x) => addDays(localDateOfMs(x.start), 1))]);
  for (const d of hrvDates) {
    const s = sleep.get(d);
    const [from, to] = s ? [s.start, s.end] : [localTimestamp(addDays(d, -1), 18), localTimestamp(d, 12)];
    const inWindow = hrvSamples.filter((x) => x.start >= from && x.start <= to && x.value > 0);
    if (inWindow.length === 0) continue;
    const mean = inWindow.reduce((a, x) => a + x.value, 0) / inWindow.length;
    day(d).hrv = { ms: Math.round(mean * 10) / 10, samples: inWindow.length, source: 'watch', updatedAt: now };
  }
  return days;
}

export function emptyHealthDay(date: IsoDate): HealthDaily {
  return { date, sleep: null, steps: null, restingHr: null, hrv: null, syncedAt: null };
}

const METRICS = ['sleep', 'steps', 'restingHr', 'hrv'] as const;

/** 同步来的值合并进本地记录：手动填过 / 改过的那项保留，不被覆盖 */
export function mergeSynced(existing: HealthDaily | undefined, date: IsoDate, synced: SyncedDay, now: number): HealthDaily {
  const base = existing ?? emptyHealthDay(date);
  const next: HealthDaily = { ...base };
  let changed = false;
  for (const k of METRICS) {
    const incoming = synced[k];
    if (!incoming || base[k]?.source === 'manual') continue;
    const { updatedAt: _a, ...a } = incoming as { updatedAt: number };
    const { updatedAt: _b, ...b } = (base[k] ?? {}) as { updatedAt?: number };
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    (next as Record<string, unknown>)[k] = incoming;
    changed = true;
  }
  return changed ? { ...next, syncedAt: now } : base;
}

// ---------------- 手动输入 ----------------

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** 入睡、起床时间（HH:mm）→ 睡眠记录。入睡时间晚于起床时间时算前一天晚上 */
export function manualSleep(date: IsoDate, bedtime: string, wake: string, now: number): SleepSummary {
  const b = HHMM.exec(bedtime);
  const w = HHMM.exec(wake);
  if (!b || !w) throw new Error('时间格式要是 HH:mm');
  const end = localTimestamp(date, Number(w[1]), Number(w[2]));
  let start = localTimestamp(date, Number(b[1]), Number(b[2]));
  if (start >= end) start = localTimestamp(addDays(date, -1), Number(b[1]), Number(b[2]));
  return { minutes: toMinutes(end - start), start, end, stages: null, source: 'manual', updatedAt: now };
}

// ---------------- 状态判断 ----------------

const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** 个人睡眠基线 = 前 14 天（不含当天）实际睡眠的中位数；不足 5 天返回 null */
export function sleepBaseline(days: readonly HealthDaily[], date: IsoDate, cfg: HealthCfg): { minutes: number; days: number } | null {
  const from = addDays(date, -cfg.sleepBaselineDays);
  const values = days.filter((d) => d.date >= from && d.date < date && d.sleep).map((d) => d.sleep!.minutes);
  if (values.length < cfg.sleepBaselineMinDays) return null;
  return { minutes: Math.round(median(values)), days: values.length };
}

export interface SleepPrefill {
  /** null = 没有昨晚的数据，不预填 */
  answer: 'normal' | 'poor' | null;
  minutes: number | null;
  baseline: number | null;
  reason: string | null;
}

export function sleepPrefill(days: readonly HealthDaily[], date: IsoDate, cfg: HealthCfg): SleepPrefill {
  const last = days.find((d) => d.date === date)?.sleep;
  const base = sleepBaseline(days, date, cfg);
  if (!last) return { answer: null, minutes: null, baseline: base?.minutes ?? null, reason: null };
  const m = last.minutes;
  if (m < cfg.shortSleepMinutes) return { answer: 'poor', minutes: m, baseline: base?.minutes ?? null, reason: `不到 ${cfg.shortSleepMinutes / 60} 小时` };
  if (base && m < base.minutes - cfg.sleepDeficitMinutes) {
    return { answer: 'poor', minutes: m, baseline: base.minutes, reason: `比平时少 ${formatDuration(base.minutes - m)}` };
  }
  return { answer: 'normal', minutes: m, baseline: base?.minutes ?? null, reason: null };
}

/** 最近 N 个有数据的日子（最多往前看 2N 天，不含当天） */
function recentValues(days: readonly HealthDaily[], date: IsoDate, n: number, pick: (d: HealthDaily) => number | undefined): number[] {
  const from = addDays(date, -2 * n);
  return days
    .filter((d) => d.date >= from && d.date < date)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map(pick)
    .filter((v): v is number => v !== undefined)
    .slice(0, n);
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: readonly number[]) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};

/**
 * 手表提示（需要至少 7 天数据才启用）：今早 HRV < 最近 7 天平均 − 1 个标准差，或静息心率 > 最近 7 天平均 + 5。
 * 返回提示文字列表；空列表 = 不提示。
 */
export function watchAlertReasons(days: readonly HealthDaily[], date: IsoDate, cfg: HealthCfg): string[] {
  const today = days.find((d) => d.date === date);
  const reasons: string[] = [];
  const n = cfg.watchWindowDays;

  const hrv = recentValues(days, date, n, (d) => d.hrv?.ms);
  if (today?.hrv && hrv.length >= cfg.watchAlertMinDays) {
    const lo = mean(hrv) - cfg.hrvSdMultiplier * sd(hrv);
    if (today.hrv.ms < lo) reasons.push(`HRV 低于你最近一周的正常范围（今早 ${Math.round(today.hrv.ms)} ms，平时 ${Math.round(mean(hrv))} ± ${Math.round(sd(hrv))} ms）`);
  }

  const rhr = recentValues(days, date, n, (d) => d.restingHr?.bpm);
  if (today?.restingHr && rhr.length >= cfg.watchAlertMinDays) {
    const avg = mean(rhr);
    if (today.restingHr.bpm > avg + cfg.restingHrRiseBpm) {
      reasons.push(`静息心率比最近一周平均高 ${Math.round(today.restingHr.bpm - avg)} 次/分（今天 ${today.restingHr.bpm}，平时 ${Math.round(avg)}）`);
    }
  }
  return reasons;
}

/** 「7 小时 5 分」 */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} 分`;
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分`;
}

/** 「23:10」 */
export function clockTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 拉取的起始日期：第一次拉 30 天；之后从上次拉到的前一天开始（当天的数据白天还会更新） */
export function pullSince(lastPulledAt: number | null, now: number, cfg: HealthCfg): IsoDate {
  const today = localDateOfMs(now);
  if (lastPulledAt === null) return addDays(today, -cfg.initialPullDays);
  const from = addDays(localDateOfMs(lastPulledAt), -1);
  const earliest = addDays(today, -cfg.initialPullDays);
  return from < earliest ? earliest : from;
}
