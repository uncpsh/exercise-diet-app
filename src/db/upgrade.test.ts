/** 已经装在手机上的第一版数据库，打开第二版 App 后自动升级，数据不丢 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { AppDB } from './db';
import { BackupSchema } from '../schema/userData';

const now = 1_760_000_000_000;

async function seedV1(name: string) {
  const v1 = new Dexie(name);
  v1.version(1).stores({
    sessions: 'id, date, status, [programId+week]',
    setLogs: 'id, sessionId, exerciseId, date',
    basketballLogs: 'id, date, endedAt',
    readinessLogs: 'id, date, sessionId',
    bodyWeights: 'date',
    meals: 'id, date, updatedAt',
    settings: 'id',
    dayMoves: 'id, fromDate, toDate, [programId+week]',
    programs: 'id',
  });
  await v1.table('meals').add({
    id: 'm1', date: '2026-10-14', mealType: 'lunch', source: 'manual', isFavorite: false, thumbnail: null, note: null,
    items: [{ id: 'f1', name: '牛肉面', portion: '1 碗', servings: 1, kcal: 650, proteinG: 30, carbsG: 90, fatG: 15, confidence: null }],
    createdAt: now, updatedAt: now,
  });
  await v1.table('readinessLogs').add({
    id: 'r1', date: '2026-10-14', sessionId: null, sleep: 'normal', soreness: 1, painOrLimp: false, illOrSevereFatigue: false,
    warmupFeel: 'light', preliminaryColor: 'GREEN', suggestedColor: 'GREEN', finalColor: 'GREEN', createdAt: now, updatedAt: now,
  });
  await v1.table('settings').add({
    id: 'singleton', activeProgramId: 'bball-2026-fall',
    profile: { sex: 'male', age: 30, heightCm: 180, weightKg: 80, goal: 'maintain' },
    diet: { loadFactors: { high: 1.9, low: 1.6, rest: 1.45, taper: 1.6, game: 1.8 }, goalFactors: { maintain: 1, bulk: 1.1, cut: 0.85 }, proteinPerKg: 1.8, weightAvgDays: 7 },
    incrementKg: { back_squat: 5 }, saveThumbnails: false, updatedAt: now,
  });
  await v1.table('bodyWeights').add({ date: '2026-10-14', weightKg: 79.5, updatedAt: now });
  v1.close();
}

describe('数据库从第一版升级到第二版', () => {
  it('补上新字段和新表，原有数据和我改过的设置不变', async () => {
    const name = `upgrade-${Math.random()}`;
    await seedV1(name);
    const db = new AppDB(name);
    await db.open();
    expect(db.verno).toBe(2);

    const meal = await db.meals.get('m1');
    expect(meal!.items[0]).toMatchObject({ name: '牛肉面', kcal: 650, grams: null, source: 'manual', myFoodId: null });
    const r = await db.readinessLogs.get('r1');
    expect(r).toMatchObject({ finalColor: 'GREEN', sleepPrefill: null, sleepMinutes: null, watchAlert: null });
    const s = await db.settings.get('singleton');
    expect(s!.diet.loadFactors.high).toBe(1.9); // 我改过的值保留
    expect(s!.incrementKg).toEqual({ back_squat: 5 });
    expect(s!.saveThumbnails).toBe(false);
    expect(s!.water.cupMl).toBe(250);
    expect(s!.sync.token).toBeNull();
    expect((await db.bodyWeights.get('2026-10-14'))!.weightKg).toBe(79.5);

    // 新表可以正常读写和按索引查询
    await db.waterLogs.add({ id: 'w1', date: '2026-10-14', at: now, ml: 250, createdAt: now });
    await db.myFoods.add({
      id: 'mf1', name: '酸奶', nameKey: '酸奶', nutrition: { basis: 'per100g', kcal: 72, proteinG: 3, carbsG: 10, fatG: 2 },
      defaultServing: null, barcode: '6901234567892', source: 'label', builtinId: null, useCount: 1, lastUsedAt: now, createdAt: now, updatedAt: now,
    });
    await db.healthDaily.put({ date: '2026-10-14', sleep: null, steps: { count: 312, asOf: now, source: 'watch', updatedAt: now }, restingHr: null, hrv: null, syncedAt: now });
    expect(await db.waterLogs.where('date').equals('2026-10-14').count()).toBe(1);
    expect((await db.myFoods.where('barcode').equals('6901234567892').first())!.name).toBe('酸奶');
    expect((await db.healthDaily.get('2026-10-14'))!.steps!.count).toBe(312);

    // 升级后的每张表都符合第二版 schema（导出时能通过校验）
    const tables = {
      sessions: await db.sessions.toArray(), setLogs: await db.setLogs.toArray(), basketballLogs: await db.basketballLogs.toArray(),
      readinessLogs: await db.readinessLogs.toArray(), bodyWeights: await db.bodyWeights.toArray(), meals: await db.meals.toArray(),
      settings: await db.settings.toArray(), dayMoves: await db.dayMoves.toArray(), programs: await db.programs.toArray(),
      myFoods: await db.myFoods.toArray(), waterLogs: await db.waterLogs.toArray(), healthDaily: await db.healthDaily.toArray(),
    };
    expect(BackupSchema.safeParse({ format: 'exercise-diet-app-backup', version: 2, exportedAt: now, tables }).success).toBe(true);
    db.close();
  });
});
