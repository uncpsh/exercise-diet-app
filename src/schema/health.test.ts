/** 快捷指令发来的数据格式：能接受的、要拒绝的、按日期 upsert 的规则 */
import { describe, expect, it } from 'vitest';
import { HealthSyncPayloadSchema, mergeDayRecord, normalizeSleepStage, parseLooseNumber, toDayRecord } from './health';
import { appDefaults } from './appDefaults';
import { FoodTableSchema } from './foods';
import { program } from '../data/program';

const example = {
  sentAt: '2026-10-16T07:05:12+08:00',
  sleep: [
    { start: '2026-10-15T23:20:00+08:00', end: '2026-10-15T23:40:00+08:00', value: '卧床' },
    { start: '2026-10-15T23:40:00+08:00', end: '2026-10-16T01:10:00+08:00', value: '核心睡眠' },
    { start: '2026-10-16T01:10:00+08:00', end: '2026-10-16T02:00:00+08:00', value: 'Deep' },
  ],
  steps: [
    { start: '2026-10-15T00:00:00+08:00', end: '2026-10-16T00:00:00+08:00', value: 11234 },
    { start: '2026-10-16T00:00:00+08:00', end: '2026-10-16T07:05:00+08:00', value: '312' },
  ],
  restingHeartRate: [{ start: '2026-10-16T06:50:00+08:00', end: '2026-10-16T06:50:00+08:00', value: '52 次/分' }],
  hrv: [{ start: '2026-10-16T05:12:00+08:00', end: '2026-10-16T05:13:00+08:00', value: 61.5 }],
};

describe('健康数据同步格式', () => {
  it('接受快捷指令的典型数据：中文睡眠类型、文字形式的数字', () => {
    const p = HealthSyncPayloadSchema.parse(example);
    expect(p.steps!.map((s) => s.value)).toEqual([11234, 312]);
    expect(p.restingHeartRate![0]!.value).toBe(52);
  });

  it('部分字段缺失、空列表、空文字都可以', () => {
    expect(HealthSyncPayloadSchema.safeParse({ sentAt: example.sentAt, steps: example.steps }).success).toBe(true);
    expect(HealthSyncPayloadSchema.safeParse({ sentAt: example.sentAt, sleep: '', steps: example.steps, hrv: null }).success).toBe(true);
    expect(HealthSyncPayloadSchema.safeParse({ sentAt: example.sentAt, sleep: [] }).success).toBe(true);
  });

  it('拒绝：没有时区的时间、什么数据都没有、数值不是数字', () => {
    const noTz = HealthSyncPayloadSchema.safeParse({ ...example, sentAt: '2026-10-16 07:05' });
    expect(noTz.success).toBe(false);
    expect(noTz.error!.issues[0]!.message).toContain('带时区的 ISO 8601');
    expect(HealthSyncPayloadSchema.safeParse({ sentAt: example.sentAt }).success).toBe(false);
    expect(HealthSyncPayloadSchema.safeParse({ ...example, hrv: [{ ...example.hrv[0], value: '很高' }] }).success).toBe(false);
  });

  it('文字形式的数字：单位、千位分隔、逗号小数点', () => {
    expect(parseLooseNumber('52 次/分')).toBe(52);
    expect(parseLooseNumber('9,412')).toBe(9412);
    expect(parseLooseNumber('12,345.6')).toBe(12345.6);
    expect(parseLooseNumber('48,5')).toBe(48.5);
    expect(parseLooseNumber(' 812 ')).toBe(812);
  });

  it('空列表当作没发：晚上再运行一次（没有新的睡眠样本）不会清掉早上存的睡眠', () => {
    const morning = toDayRecord(HealthSyncPayloadSchema.parse(example), 1);
    const evening = toDayRecord(HealthSyncPayloadSchema.parse({ sentAt: '2026-10-16T22:00:00+08:00', sleep: [], steps: [{ start: '2026-10-16T00:00:00+08:00', end: '2026-10-16T22:00:00+08:00', value: '9,001' }] }), 2);
    expect(evening.sleep).toBeUndefined();
    const merged = mergeDayRecord(morning, evening);
    expect(merged.sleep).toEqual(morning.sleep);
    expect(merged.steps).toEqual([expect.objectContaining({ value: 9001 })]);
  });

  it('睡眠类型：中文、英文、HealthKit 数字都认', () => {
    expect(['卧床', 'In Bed', '清醒', 'Awake', '核心睡眠', 'Core', 'Asleep (Core)', '深度睡眠', 'Deep', '快速动眼睡眠', 'REM', '睡眠', 'Asleep', '未指定', 'Asleep (Unspecified)'].map(normalizeSleepStage)).toEqual([
      'inBed', 'inBed', 'awake', 'awake', 'core', 'core', 'core', 'deep', 'deep', 'rem', 'rem', 'asleep', 'asleep', 'asleep', 'asleep',
    ]);
    expect([0, 1, 2, 3, 4, 5, 9].map(normalizeSleepStage)).toEqual(['inBed', 'asleep', 'awake', 'core', 'deep', 'rem', 'unknown']);
    expect(normalizeSleepStage('午睡?')).toBe('unknown');
  });

  it('按发送方的本地日期存储（不转 UTC）', () => {
    const r = toDayRecord(HealthSyncPayloadSchema.parse({ ...example, sentAt: '2026-10-16T00:30:00+08:00' }), 1);
    expect(r.date).toBe('2026-10-16'); // UTC 还是 10/15，按本地是 10/16
    expect(r.sleep!.map((s) => s.stage)).toEqual(['inBed', 'core', 'deep']);
    expect(r.sleep![1]!.end - r.sleep![1]!.start).toBe(90 * 60_000);
  });

  it('同一天重复发送：这次发了的项整组替换，不重复；没发的项保留', () => {
    const first = toDayRecord(HealthSyncPayloadSchema.parse(example), 100);
    const again = mergeDayRecord(first, toDayRecord(HealthSyncPayloadSchema.parse(example), 200));
    expect(again.sleep).toHaveLength(3);
    expect(again.steps).toHaveLength(2);
    const stepsOnly = mergeDayRecord(again, toDayRecord(HealthSyncPayloadSchema.parse({ sentAt: '2026-10-16T12:00:00+08:00', steps: [{ ...example.steps[1], value: 6020 }] }), 300));
    expect(stepsOnly.steps!.map((s) => s.value)).toEqual([6020]);
    expect(stepsOnly.sleep).toHaveLength(3);
    expect(stepsOnly.hrv).toHaveLength(1);
    expect(stepsOnly.receivedAt).toBe(300);
  });
});

describe('参数文件', () => {
  it('appDefaults.json：饮食、喝水、睡眠和手表阈值', () => {
    expect(appDefaults.water).toMatchObject({ mlPerKg: 35, cupMl: 250, extraMlByLoadType: { high: 750, game: 750, taper: 250 } });
    expect(appDefaults.health).toMatchObject({ sleepBaselineDays: 14, sleepBaselineMinDays: 5, shortSleepMinutes: 360, sleepDeficitMinutes: 60, watchAlertMinDays: 7, hrvSdMultiplier: 1, restingHrRiseBpm: 5, serverRetentionDays: 90 });
    expect(appDefaults.health.sleepStagesCounted).toEqual(['core', 'deep', 'rem', 'asleep']);
  });

  it('计划规则：手表提示算作 YELLOW 条件', () => {
    expect(program.rules.readiness.yellow.onWatchAlert).toBe(true);
  });

  it('内置食材表格式：拒绝重复 id 和非法拼音首字母', () => {
    const food = { id: 'chicken-breast', name: '鸡胸肉', aliases: ['鸡胸'], initials: ['jxr', 'jx'], category: 'meat', basis: 'per100g', kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6, servings: [{ label: '1 块', grams: 150 }], fdcId: 171477 };
    expect(FoodTableSchema.safeParse({ version: 1, source: 'USDA', generatedAt: '2026-10-15', foods: [food] }).success).toBe(true);
    expect(FoodTableSchema.safeParse({ version: 1, source: 'USDA', generatedAt: '2026-10-15', foods: [food, food] }).success).toBe(false);
    expect(FoodTableSchema.safeParse({ version: 1, source: 'USDA', generatedAt: '2026-10-15', foods: [{ ...food, initials: ['鸡'] }] }).success).toBe(false);
  });
});
