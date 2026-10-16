/**
 * 健康数据同步格式（SPEC 第 8 节）。服务器端 /api/health-sync 和 App 端共用。
 *
 * 快捷指令只负责「查找健康样本 → 原样发送」，不做任何计算：
 *   POST /api/health-sync，请求头 Authorization: Bearer <SYNC_TOKEN>，body 见 HealthSyncPayloadSchema。
 * 服务器按「发送那天的本地日期」upsert：同一天再发一次，同一项数据整组替换，不会重复；没发的项保留原样。
 * App 拉取后自己算睡眠时长（归到起床那天）、HRV 均值等，写入本地 healthDaily。
 */
import { z } from 'zod';
import type { SleepStage } from './appDefaults';

// 服务器（api/）也直接用这个文件，所以这里只依赖 zod，不引用其他文件（Node 运行时要求带扩展名的导入）
const IsoDateSchema = z.iso.date();

/** 带时区的 ISO 8601 时间，快捷指令「格式化日期 → ISO 8601（包含时间）」的输出，如 2026-10-16T07:05:12+08:00 */
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

export const IsoDateTimeSchema = z
  .string()
  .trim()
  .refine((s) => ISO_WITH_OFFSET.test(s) && !Number.isNaN(Date.parse(s)), {
    message: '时间格式要是带时区的 ISO 8601，例如 2026-10-16T07:05:12+08:00',
  });

/** 文字形式的数字：「52」「52 次/分」「9,412」（千位分隔）「48,5」（逗号小数点） */
export function parseLooseNumber(v: string): number {
  let t = v.trim().replace(/\s+/g, '');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  return Number.parseFloat(t);
}

/** 快捷指令里的数值有时会变成文字，取开头的数字 */
const LooseNumber = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const n = typeof v === 'number' ? v : parseLooseNumber(v);
  if (!Number.isFinite(n)) {
    ctx.addIssue({ code: 'custom', message: `不是数字：${String(v)}` });
    return z.NEVER;
  }
  return n;
});

/**
 * 没查到样本时快捷指令可能发空文字或 null，当作没发；
 * 只有一个样本时快捷指令有时会发成单个对象而不是数组，自动包成数组
 */
const optionalList = <T extends z.ZodType>(item: T, max: number) =>
  z.preprocess(
    (v) => (v === '' || v === null ? undefined : v !== undefined && typeof v === 'object' && !Array.isArray(v) ? [v] : v),
    z.array(item).max(max).optional(),
  );

export const SleepSampleInSchema = z.object({
  start: IsoDateTimeSchema,
  end: IsoDateTimeSchema,
  /** 健康 app 里的睡眠类型原文（中文或英文都行），或 HealthKit 的数字 0–5 */
  value: z.union([z.string(), z.number()]),
});

export const QuantitySampleInSchema = z.object({
  start: IsoDateTimeSchema,
  end: IsoDateTimeSchema,
  value: LooseNumber,
});

export const HealthSyncPayloadSchema = z
  .object({
    /** 快捷指令运行的时间；决定这批数据存在哪一天 */
    sentAt: IsoDateTimeSchema,
    /** 昨晚的睡眠分段 */
    sleep: optionalList(SleepSampleInSchema, 1000),
    /** 步数：按天汇总的样本（今天和昨天） */
    steps: optionalList(QuantitySampleInSchema, 400),
    /** 静息心率（次/分） */
    restingHeartRate: optionalList(QuantitySampleInSchema, 200),
    /** HRV（SDNN，毫秒）：昨晚到今早的样本 */
    hrv: optionalList(QuantitySampleInSchema, 1000),
  })
  .refine((p) => p.sleep || p.steps || p.restingHeartRate || p.hrv, { message: '至少要包含 sleep / steps / restingHeartRate / hrv 中的一项' });
export type HealthSyncPayload = z.output<typeof HealthSyncPayloadSchema>;

// ---------------- 服务器存储 / App 拉取的格式 ----------------

const Ms = z.number().int();

export const StoredSleepSampleSchema = z.strictObject({ start: Ms, end: Ms, stage: z.enum(['inBed', 'asleep', 'core', 'deep', 'rem', 'awake', 'unknown']), raw: z.string() });
export const StoredQuantitySampleSchema = z.strictObject({ start: Ms, end: Ms, value: z.number() });

export const HealthDayRecordSchema = z.strictObject({
  /** 发送那天的本地日期（取自 sentAt 里的时区） */
  date: IsoDateSchema,
  sentAt: Ms,
  /** 服务器收到的时间 */
  receivedAt: Ms,
  sleep: z.array(StoredSleepSampleSchema).optional(),
  steps: z.array(StoredQuantitySampleSchema).optional(),
  restingHeartRate: z.array(StoredQuantitySampleSchema).optional(),
  hrv: z.array(StoredQuantitySampleSchema).optional(),
});
export type HealthDayRecord = z.output<typeof HealthDayRecordSchema>;

export const HealthPullResponseSchema = z.strictObject({
  days: z.array(HealthDayRecordSchema),
  lastReceivedAt: Ms.nullable(),
});
export type HealthPullResponse = z.output<typeof HealthPullResponseSchema>;

/** 健康 app 的睡眠类型 → 统一的分段名。中文、英文、HealthKit 数字都认 */
export function normalizeSleepStage(raw: string | number): SleepStage | 'unknown' {
  if (typeof raw === 'number') return (['inBed', 'asleep', 'awake', 'core', 'deep', 'rem'] as const)[raw] ?? 'unknown';
  const s = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (/inbed|卧床|在床/.test(s)) return 'inBed';
  if (/awake|清醒|醒着/.test(s)) return 'awake';
  if (/core|核心|浅/.test(s)) return 'core';
  if (/deep|深/.test(s)) return 'deep';
  if (/rem|快速/.test(s)) return 'rem';
  if (/asleep|unspecified|睡眠|睡着|未指定|未细分/.test(s)) return 'asleep';
  return 'unknown';
}

/** 「2026-10-16T07:05:12+08:00」→「2026-10-16」：按发送方自己的时区取日期，不转 UTC */
export function localDateOf(iso: string): string {
  return iso.slice(0, 10);
}

/** 把一次发送整理成存储格式。空列表（这段时间没有样本）当作没发，不会清掉之前存的数据 */
export function toDayRecord(payload: HealthSyncPayload, receivedAt: number): HealthDayRecord {
  const q = (list: { start: string; end: string; value: number }[] | undefined) =>
    list?.map((x) => ({ start: Date.parse(x.start), end: Date.parse(x.end), value: x.value }));
  return {
    date: localDateOf(payload.sentAt),
    sentAt: Date.parse(payload.sentAt),
    receivedAt,
    ...(payload.sleep?.length ? { sleep: payload.sleep.map((x) => ({ start: Date.parse(x.start), end: Date.parse(x.end), stage: normalizeSleepStage(x.value), raw: String(x.value) })) } : {}),
    ...(payload.steps?.length ? { steps: q(payload.steps) } : {}),
    ...(payload.restingHeartRate?.length ? { restingHeartRate: q(payload.restingHeartRate) } : {}),
    ...(payload.hrv?.length ? { hrv: q(payload.hrv) } : {}),
  };
}

/** 同一天的 upsert：这次发了的项整组替换（重复发送不重复），没发的项保留 */
export function mergeDayRecord(existing: HealthDayRecord | null, incoming: HealthDayRecord): HealthDayRecord {
  if (!existing) return incoming;
  return {
    ...existing,
    sentAt: Math.max(existing.sentAt, incoming.sentAt),
    receivedAt: incoming.receivedAt,
    ...(incoming.sleep ? { sleep: incoming.sleep } : {}),
    ...(incoming.steps ? { steps: incoming.steps } : {}),
    ...(incoming.restingHeartRate ? { restingHeartRate: incoming.restingHeartRate } : {}),
    ...(incoming.hrv ? { hrv: incoming.hrv } : {}),
  };
}
