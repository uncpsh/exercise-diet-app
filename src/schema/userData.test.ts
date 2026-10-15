import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, BackupSchema, SettingsSchema, type Backup } from './userData';
import { createDefaultSettings } from '../data/defaultSettings';

const now = 1_760_000_000_000;

const sample: Backup = {
  format: BACKUP_FORMAT,
  version: 1,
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
        id: 'r1', date: '2026-10-14', sessionId: 's1', sleep: 'normal', soreness: 2, painOrLimp: false, illOrSevereFatigue: false,
        warmupFeel: 'light', preliminaryColor: 'GREEN', suggestedColor: 'GREEN', finalColor: 'GREEN', createdAt: now, updatedAt: now,
      },
    ],
    bodyWeights: [{ date: '2026-10-14', weightKg: 78.4, updatedAt: now }],
    meals: [
      {
        id: 'm1', date: '2026-10-14', mealType: 'lunch', source: 'photo', isFavorite: true, thumbnail: null, note: null,
        items: [{ id: 'f1', name: '宫保鸡丁盖饭', portion: '1 份', servings: 1, kcal: 750, proteinG: 32, carbsG: 95, fatG: 24, confidence: 'medium' }],
        createdAt: now, updatedAt: now,
      },
    ],
    settings: [createDefaultSettings(now)],
    dayMoves: [{ id: 'd1', programId: 'bball-2026-fall', week: 4, dayId: 'D', fromDate: '2026-10-16', toDate: '2026-10-15', createdAt: now }],
    programs: [],
  },
};

describe('用户数据 schema', () => {
  it('默认设置合法', () => {
    expect(() => SettingsSchema.parse(createDefaultSettings(now))).not.toThrow();
  });

  it('导出文件往返一致', () => {
    const parsed = BackupSchema.parse(JSON.parse(JSON.stringify(sample)));
    expect(parsed).toEqual(sample);
  });

  it('拒绝 UTC 风格的日期和多余字段', () => {
    const bad = structuredClone(sample) as any;
    bad.tables.bodyWeights[0].date = '2026-10-14T00:00:00Z';
    expect(BackupSchema.safeParse(bad).success).toBe(false);
    const extra = structuredClone(sample) as any;
    extra.tables.meals[0].unknownField = 1;
    expect(BackupSchema.safeParse(extra).success).toBe(false);
  });
});
