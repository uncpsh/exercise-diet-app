/** SPEC 第 11 节：睡眠计算、睡眠预填、手表提示、手动修改不被同步覆盖 */
import { describe, expect, it } from 'vitest';
import { appDefaults } from '../schema/appDefaults';
import type { HealthDayRecord } from '../schema/health';
import type { HealthDaily } from '../schema/userData';
import { addDays, localTimestamp } from '../lib/date';
import { deriveDays, formatDuration, manualSleep, mergeSynced, pullSince, sleepBaseline, sleepByWakeDate, sleepPrefill, unionIntervals, watchAlertReasons, emptyHealthDay } from './health';

const cfg = appDefaults.health;
const NOW = localTimestamp('2026-10-16', 7, 10);
const t = (date: string, h: number, m = 0) => localTimestamp(date, h, m);
type Stage = NonNullable<HealthDayRecord['sleep']>[number]['stage'];
const seg = (stage: Stage, start: number, end: number) => ({ start, end, stage, raw: stage });

describe('睡眠计算', () => {
  it('区间并集', () => {
    expect(unionIntervals([[5, 8], [1, 3], [2, 4], [8, 9]])).toEqual([[1, 4], [5, 9]]);
  });

  it('排除卧床和清醒；跨午夜归到起床那天；入睡 / 起床时间', () => {
    const night = [
      seg('inBed', t('2026-10-15', 22, 50), t('2026-10-16', 7, 0)),
      seg('core', t('2026-10-15', 23, 10), t('2026-10-16', 1, 0)),
      seg('deep', t('2026-10-16', 1, 0), t('2026-10-16', 2, 0)),
      seg('awake', t('2026-10-16', 2, 0), t('2026-10-16', 2, 20)),
      seg('rem', t('2026-10-16', 2, 20), t('2026-10-16', 3, 0)),
      seg('core', t('2026-10-16', 3, 0), t('2026-10-16', 6, 40)),
    ];
    const r = sleepByWakeDate(night, cfg.sleepStagesCounted, NOW);
    expect([...r.keys()]).toEqual(['2026-10-16']);
    const s = r.get('2026-10-16')!;
    expect(s.minutes).toBe(110 + 60 + 40 + 220); // 7 小时 10 分
    expect(s.start).toBe(t('2026-10-15', 23, 10));
    expect(s.end).toBe(t('2026-10-16', 6, 40));
    expect(s.stages).toEqual({ core: 330, deep: 60, rem: 40, asleep: 0, awake: 20, inBed: 450 }); // 各分段只算入睡到起床之间
    expect(s.stages!.core).toBe(330);
  });

  it('重叠分段去重（iPhone 和手表都记了）', () => {
    const r = sleepByWakeDate(
      [
        seg('asleep', t('2026-10-15', 23, 0), t('2026-10-16', 7, 0)),
        seg('core', t('2026-10-15', 23, 30), t('2026-10-16', 3, 0)),
        seg('deep', t('2026-10-16', 2, 0), t('2026-10-16', 4, 0)), // 和 core 重叠 1 小时
      ],
      cfg.sleepStagesCounted,
      NOW,
    ).get('2026-10-16')!;
    expect(r.minutes).toBe(8 * 60);
    expect(r.stages).toMatchObject({ core: 210, deep: 120, asleep: 8 * 60 - 270 }); // 未细分只算没被覆盖的 3.5 小时 + 0.5 小时
  });

  it('只有「未细分睡眠」类型时也能算；午睡不算进昨晚', () => {
    const r = sleepByWakeDate(
      [
        seg('asleep', t('2026-10-15', 0, 30), t('2026-10-15', 6, 30)),
        seg('asleep', t('2026-10-15', 13, 0), t('2026-10-15', 13, 40)),
      ],
      cfg.sleepStagesCounted,
      NOW,
    );
    expect(r.get('2026-10-15')).toMatchObject({ minutes: 360, stages: { asleep: 360, core: 0 } });
  });

  it('夜里醒来超过 3 小时算两次睡眠；不足 3 小时算同一晚', () => {
    const r = sleepByWakeDate(
      [seg('core', t('2026-10-15', 23, 0), t('2026-10-16', 2, 0)), seg('core', t('2026-10-16', 4, 0), t('2026-10-16', 7, 0))],
      cfg.sleepStagesCounted,
      NOW,
    );
    expect(r.get('2026-10-16')).toMatchObject({ minutes: 360, start: t('2026-10-15', 23, 0) });
  });
});

const rec = (p: Partial<HealthDayRecord> & Pick<HealthDayRecord, 'date'>): HealthDayRecord => ({ sentAt: t(p.date, 7, 5), receivedAt: t(p.date, 7, 5), ...p });

describe('从同步记录算每天的值', () => {
  it('睡眠、步数（以最近一次为准）、静息心率、HRV（入睡到起床的平均）', () => {
    const records = [
      rec({
        date: '2026-10-15',
        steps: [{ start: t('2026-10-15', 0), end: t('2026-10-15', 7, 5), value: 600 }],
      }),
      rec({
        date: '2026-10-16',
        sleep: [seg('core', t('2026-10-15', 23, 0), t('2026-10-16', 6, 30))],
        steps: [
          { start: t('2026-10-15', 0), end: t('2026-10-16', 0), value: 9412 },
          { start: t('2026-10-16', 0), end: t('2026-10-16', 7, 5), value: 812 },
        ],
        restingHeartRate: [
          { start: t('2026-10-15', 0), end: t('2026-10-15', 23, 0), value: 55 },
          { start: t('2026-10-16', 0), end: t('2026-10-16', 6, 50), value: 52 },
        ],
        hrv: [
          { start: t('2026-10-15', 21, 0), end: t('2026-10-15', 21, 1), value: 90 }, // 入睡前，不算
          { start: t('2026-10-16', 1, 0), end: t('2026-10-16', 1, 1), value: 40 },
          { start: t('2026-10-16', 4, 0), end: t('2026-10-16', 4, 1), value: 50 },
        ],
      }),
    ];
    const days = deriveDays(records, cfg, NOW);
    expect(days.get('2026-10-16')).toMatchObject({
      sleep: { minutes: 450, source: 'watch' },
      steps: { count: 812, asOf: t('2026-10-16', 7, 5) },
      restingHr: { bpm: 52, at: t('2026-10-16', 6, 50) },
      hrv: { ms: 45, samples: 2 },
    });
    expect(days.get('2026-10-15')!.steps!.count).toBe(9412); // 昨天全天，替换掉早上的 600
  });

  it('步数取最大：之后某次同步的查询窗口只覆盖半天，不会把全天总数改小', () => {
    const records = [
      rec({ date: '2026-10-16', steps: [{ start: t('2026-10-15', 0), end: t('2026-10-16', 0), value: 9412 }] }),
      rec({ date: '2026-10-17', steps: [{ start: t('2026-10-15', 7, 5), end: t('2026-10-16', 0), value: 5100 }] }),
    ];
    expect(deriveDays(records, cfg, NOW).get('2026-10-15')!.steps!.count).toBe(9412);
  });

  it('没有睡眠数据时 HRV 用前一天 18:00 到当天 12:00 的样本', () => {
    const days = deriveDays([rec({ date: '2026-10-16', hrv: [{ start: t('2026-10-16', 3), end: t('2026-10-16', 3), value: 61 }] })], cfg, NOW);
    expect(days.get('2026-10-16')!.hrv).toMatchObject({ ms: 61, samples: 1 });
  });
});

describe('手动修改的睡眠不被同步覆盖', () => {
  const synced = deriveDays([rec({ date: '2026-10-16', sleep: [seg('core', t('2026-10-15', 23), t('2026-10-16', 5))], steps: [{ start: t('2026-10-16', 0), end: NOW, value: 500 }] })], cfg, NOW).get('2026-10-16')!;

  it('手动填的那项保留，其他项照常更新', () => {
    const manual = { ...emptyHealthDay('2026-10-16'), sleep: manualSleep('2026-10-16', '23:30', '07:15', NOW - 1000) };
    const merged = mergeSynced(manual, '2026-10-16', synced, NOW);
    expect(merged.sleep).toMatchObject({ minutes: 465, source: 'manual' });
    expect(merged.steps).toMatchObject({ count: 500, source: 'watch' });
    expect(merged.syncedAt).toBe(NOW);
  });

  it('没手动改过：同步的值写入；内容没变时不更新', () => {
    const merged = mergeSynced(undefined, '2026-10-16', synced, NOW);
    expect(merged.sleep).toMatchObject({ minutes: 360, source: 'watch' });
    expect(mergeSynced(merged, '2026-10-16', { ...synced, sleep: { ...synced.sleep!, updatedAt: NOW + 5 } }, NOW + 5)).toBe(merged);
  });

  it('手动输入入睡 / 起床时间', () => {
    expect(manualSleep('2026-10-16', '23:30', '07:15', NOW)).toMatchObject({ minutes: 465, start: t('2026-10-15', 23, 30), end: t('2026-10-16', 7, 15), stages: null });
    expect(manualSleep('2026-10-16', '01:00', '08:00', NOW)).toMatchObject({ minutes: 420, start: t('2026-10-16', 1) });
    expect(() => manualSleep('2026-10-16', '25:00', '08:00', NOW)).toThrow();
  });
});

const sleepDay = (date: string, minutes: number): HealthDaily => ({
  ...emptyHealthDay(date),
  sleep: { minutes, start: 0, end: 0, stages: null, source: 'watch', updatedAt: 0 },
});
const history = (n: number, minutes: number, until = '2026-10-15') => Array.from({ length: n }, (_, i) => sleepDay(addDays(until, -i), minutes));

describe('睡眠预填', () => {
  it('基线 ≥ 5 天：比基线少 60 分钟以上 → 明显不足', () => {
    const days = [...history(14, 450), sleepDay('2026-10-16', 380)];
    expect(sleepBaseline(days, '2026-10-16', cfg)).toEqual({ minutes: 450, days: 14 });
    expect(sleepPrefill(days, '2026-10-16', cfg)).toMatchObject({ answer: 'poor', minutes: 380, baseline: 450, reason: '比平时少 1 小时 10 分' });
    expect(sleepPrefill([...history(14, 450), sleepDay('2026-10-16', 400)], '2026-10-16', cfg).answer).toBe('normal');
  });

  it('基线中位数：只看前 14 天，不含当天', () => {
    const days = [...history(3, 300), ...history(4, 480, '2026-10-12'), sleepDay('2026-09-20', 100), sleepDay('2026-10-16', 999)];
    expect(sleepBaseline(days, '2026-10-16', cfg)).toEqual({ minutes: 480, days: 7 });
  });

  it('基线 < 5 天：只用「< 6 小时」这一条', () => {
    const days = [...history(4, 540), sleepDay('2026-10-16', 400)];
    expect(sleepBaseline(days, '2026-10-16', cfg)).toBeNull();
    expect(sleepPrefill(days, '2026-10-16', cfg)).toMatchObject({ answer: 'normal', baseline: null });
  });

  it('< 6 小时 → 明显不足', () => {
    expect(sleepPrefill([sleepDay('2026-10-16', 359)], '2026-10-16', cfg)).toMatchObject({ answer: 'poor', reason: '不到 6 小时' });
    expect(sleepPrefill([sleepDay('2026-10-16', 360)], '2026-10-16', cfg).answer).toBe('normal');
  });

  it('没有昨晚数据：不预填', () => {
    expect(sleepPrefill(history(14, 450), '2026-10-16', cfg)).toMatchObject({ answer: null, minutes: null, baseline: 450 });
  });

  it('时长显示', () => {
    expect(formatDuration(430)).toBe('7 小时 10 分');
    expect(formatDuration(360)).toBe('6 小时');
    expect(formatDuration(45)).toBe('45 分');
  });
});

const watchDay = (date: string, hrv: number | null, rhr: number | null): HealthDaily => ({
  ...emptyHealthDay(date),
  hrv: hrv === null ? null : { ms: hrv, samples: 3, source: 'watch', updatedAt: 0 },
  restingHr: rhr === null ? null : { bpm: rhr, at: 0, source: 'watch', updatedAt: 0 },
});
// 最近 7 天 HRV 均值 50、标准差 ≈ 4.3；静息心率均值 52
const week = [48, 52, 46, 54, 50, 56, 44].map((h, i) => watchDay(addDays('2026-10-15', -i), h, 52));

describe('手表提示', () => {
  it('HRV 低于 均值 − 1SD 触发', () => {
    expect(watchAlertReasons([...week, watchDay('2026-10-16', 45, 52)], '2026-10-16', cfg)).toEqual([expect.stringContaining('HRV 低于你最近一周的正常范围')]);
    expect(watchAlertReasons([...week, watchDay('2026-10-16', 46, 52)], '2026-10-16', cfg)).toEqual([]);
  });

  it('静息心率 > 均值 + 5 触发', () => {
    expect(watchAlertReasons([...week, watchDay('2026-10-16', 50, 58)], '2026-10-16', cfg)).toEqual(['静息心率比最近一周平均高 6 次/分（今天 58，平时 52）']);
    expect(watchAlertReasons([...week, watchDay('2026-10-16', 50, 57)], '2026-10-16', cfg)).toEqual([]);
  });

  it('两条都满足时都提示', () => {
    expect(watchAlertReasons([...week, watchDay('2026-10-16', 30, 60)], '2026-10-16', cfg)).toHaveLength(2);
  });

  it('数据不足 7 天不触发；中间缺一两天时往前补', () => {
    expect(watchAlertReasons([...week.slice(0, 6), watchDay('2026-10-16', 20, 70)], '2026-10-16', cfg)).toEqual([]);
    const gappy = [...week.slice(0, 6), watchDay('2026-10-07', 50, 52), watchDay('2026-10-16', 20, 70)];
    expect(watchAlertReasons(gappy, '2026-10-16', cfg)).toHaveLength(2);
    expect(watchAlertReasons([...week, watchDay('2026-10-16', null, null)], '2026-10-16', cfg)).toEqual([]);
  });
});

describe('拉取范围', () => {
  it('第一次拉 30 天；之后从上次的前一天开始', () => {
    expect(pullSince(null, NOW, cfg)).toBe('2026-09-16');
    expect(pullSince(t('2026-10-15', 8), NOW, cfg)).toBe('2026-10-14');
    expect(pullSince(t('2026-01-01', 8), NOW, cfg)).toBe('2026-09-16');
  });
});
