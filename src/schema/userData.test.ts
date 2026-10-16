import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, BackupSchema, HealthDailySchema, MyFoodSchema, SettingsSchema, WaterLogSchema, type Backup } from './userData';
import { createDefaultSettings } from '../data/defaultSettings';
import { upgradeBackupJson } from '../db/upgrade';

const now = 1_760_000_000_000;

export const sampleBackup: Backup = {
  format: BACKUP_FORMAT,
  version: 2,
  exportedAt: now,
  tables: {
    sessions: [
      {
        id: 's1', date: '2026-10-14', programId: 'bball-2026-fall', week: 4, dayId: 'C',
        readiness: 'GREEN', readinessLogId: 'r1', redOptionId: null,
        toggles: { noHexBar: false, noPartner: false, timeShort: false }, slotChoices: {},
        colorChanges: [], slotStates: { carry: { state: 'skipped', reason: null, at: now } },
        stage: 'done', cursor: null, restTimer: null,
        startedAt: now, endedAt: now + 85 * 60_000, durationMin: 85, sessionRpe: 7, legSoreness: 3,
        status: 'completed', basketballLogId: null, createdAt: now, updatedAt: now,
      },
    ],
    setLogs: [
      {
        id: 'l1', sessionId: 's1', date: '2026-10-14', slotId: 'hex_dl', exerciseId: 'hex_bar_deadlift',
        setIndex: 2, side: 'none', weightKg: 120, reps: 3, durationSec: null, sprintTimeSec: null,
        rpe: 7, completed: true, readiness: 'GREEN', targetSets: 3, targetReps: { min: 3, max: 3 }, loggedAt: now,
      },
    ],
    basketballLogs: [
      { id: 'b1', date: '2026-10-16', type: 'pickup', durationMin: 90, rpe: 8, intenseFullCourt: true, endedAt: now, note: null, createdAt: now, updatedAt: now },
    ],
    readinessLogs: [
      {
        id: 'r1', date: '2026-10-14', sessionId: 's1', sleep: 'poor', soreness: 2, painOrLimp: false, illOrSevereFatigue: false,
        warmupFeel: 'light', sleepPrefill: 'poor', sleepMinutes: 352, watchAlert: { reasons: ['HRV 低于你最近一周的正常范围'], ignored: false },
        preliminaryColor: 'YELLOW', suggestedColor: 'YELLOW', finalColor: 'YELLOW', createdAt: now, updatedAt: now,
      },
    ],
    bodyWeights: [{ date: '2026-10-14', weightKg: 78.4, updatedAt: now }],
    meals: [
      {
        id: 'm1', date: '2026-10-14', mealType: 'lunch', source: 'photo', isFavorite: true, thumbnail: null, note: null,
        items: [
          { id: 'f1', name: '宫保鸡丁盖饭', portion: '1 份（约 450 g）', servings: 1, grams: 450, kcal: 750, proteinG: 32, carbsG: 95, fatG: 24, confidence: 'medium', source: 'photo', myFoodId: 'mf1' },
          { id: 'f2', name: '鸡胸肉', portion: '150 g', servings: 1, grams: 150, kcal: 248, proteinG: 46.5, carbsG: 0, fatG: 5.4, confidence: null, source: 'search', myFoodId: 'mf2' },
        ],
        createdAt: now, updatedAt: now,
      },
    ],
    settings: [{ ...createDefaultSettings(now), sync: { token: null, lastPulledAt: now, lastReceivedAt: now } }],
    dayMoves: [{ id: 'd1', programId: 'bball-2026-fall', week: 4, dayId: 'D', fromDate: '2026-10-16', toDate: '2026-10-15', createdAt: now }],
    programs: [],
    myFoods: [
      {
        id: 'mf1', name: '宫保鸡丁盖饭', nameKey: '宫保鸡丁盖饭', nutrition: { basis: 'perServing', kcal: 750, proteinG: 32, carbsG: 95, fatG: 24 },
        defaultServing: { label: '1 份', grams: 450 }, barcode: null, source: 'photo', builtinId: null, useCount: 3, lastUsedAt: now, createdAt: now, updatedAt: now,
      },
      {
        id: 'mf3', name: '某品牌酸奶', nameKey: '某品牌酸奶', nutrition: { basis: 'per100g', kcal: 72, proteinG: 3.1, carbsG: 9.8, fatG: 2.3 },
        defaultServing: { label: '1 杯', grams: 200 }, barcode: '6901234567892', source: 'label', builtinId: null, useCount: 1, lastUsedAt: now, createdAt: now, updatedAt: now,
      },
    ],
    waterLogs: [{ id: 'w1', date: '2026-10-14', at: now, ml: 250, createdAt: now }],
    healthDaily: [
      {
        date: '2026-10-14',
        sleep: { minutes: 352, start: now - 7 * 3_600_000, end: now - 3_600_000, stages: { core: 220, deep: 60, rem: 72, asleep: 0, awake: 18, inBed: 0 }, source: 'watch', updatedAt: now },
        steps: { count: 312, asOf: now, source: 'watch', updatedAt: now },
        restingHr: { bpm: 52, at: now, source: 'watch', updatedAt: now },
        hrv: { ms: 61.5, samples: 6, source: 'watch', updatedAt: now },
        syncedAt: now,
      },
      { date: '2026-10-13', sleep: { minutes: 450, start: now - 31 * 3_600_000, end: now - 23.5 * 3_600_000, stages: null, source: 'manual', updatedAt: now }, steps: null, restingHr: null, hrv: null, syncedAt: null },
    ],
  },
};

describe('用户数据 schema（第二版）', () => {
  it('默认设置合法，带喝水参数和空的同步设置', () => {
    const s = SettingsSchema.parse(createDefaultSettings(now));
    expect(s.water).toEqual({ mlPerKg: 35, extraMlByLoadType: { high: 750, game: 750, taper: 250, low: 0, rest: 0 }, cupMl: 250, quickAddMl: 500 });
    expect(s.sync).toEqual({ token: null, lastPulledAt: null, lastReceivedAt: null });
  });

  it('导出文件往返一致（含个人食物库、喝水、健康数据）', () => {
    expect(BackupSchema.parse(JSON.parse(JSON.stringify(sampleBackup)))).toEqual(sampleBackup);
  });

  it('拒绝 UTC 风格的日期、多余字段、不合理的数值', () => {
    const bad = structuredClone(sampleBackup) as any;
    bad.tables.bodyWeights[0].date = '2026-10-14T00:00:00Z';
    expect(BackupSchema.safeParse(bad).success).toBe(false);
    const extra = structuredClone(sampleBackup) as any;
    extra.tables.meals[0].unknownField = 1;
    expect(BackupSchema.safeParse(extra).success).toBe(false);
    expect(WaterLogSchema.safeParse({ id: 'w', date: '2026-10-14', at: now, ml: 0, createdAt: now }).success).toBe(false);
    expect(MyFoodSchema.safeParse({ ...sampleBackup.tables.myFoods[1], barcode: '12ab' }).success).toBe(false);
    expect(HealthDailySchema.safeParse({ ...sampleBackup.tables.healthDaily[0], sleep: { ...sampleBackup.tables.healthDaily[0]!.sleep, source: 'phone' } }).success).toBe(false);
  });

  it('第一版导出的备份文件能升级成第二版并通过校验', () => {
    const v1 = structuredClone(sampleBackup) as any;
    v1.version = 1;
    delete v1.tables.myFoods;
    delete v1.tables.waterLogs;
    delete v1.tables.healthDaily;
    for (const m of v1.tables.meals) for (const i of m.items) delete i.grams, delete i.source, delete i.myFoodId;
    for (const r of v1.tables.readinessLogs) delete r.sleepPrefill, delete r.sleepMinutes, delete r.watchAlert;
    for (const s of v1.tables.settings) delete s.water, delete s.sync;
    expect(BackupSchema.safeParse(v1).success).toBe(false);

    const upgraded = BackupSchema.parse(upgradeBackupJson(v1));
    expect(upgraded.version).toBe(2);
    expect(upgraded.tables.meals[0]!.items.map((i) => [i.grams, i.source, i.myFoodId])).toEqual([
      [null, 'photo', null],
      [null, 'photo', null],
    ]);
    expect(upgraded.tables.readinessLogs[0]).toMatchObject({ sleepPrefill: null, sleepMinutes: null, watchAlert: null, finalColor: 'YELLOW' });
    expect(upgraded.tables.settings[0]!.water.cupMl).toBe(250);
    expect(upgraded.tables.myFoods).toEqual([]);
    expect(upgraded.tables.sessions).toEqual(sampleBackup.tables.sessions);
  });
});
