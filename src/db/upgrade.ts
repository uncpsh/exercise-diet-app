/**
 * 第一版数据 → 第二版：数据库升级（db.ts version 2）和导入第一版备份文件共用这些函数。
 * 只补新字段，不改已有的值。
 */
import { appDefaults } from '../schema/appDefaults';

type Row = Record<string, unknown>;

export function upgradeMealV1(meal: Row): Row {
  const source = meal.source;
  const items = Array.isArray(meal.items) ? (meal.items as Row[]) : [];
  return {
    ...meal,
    items: items.map((i) => ({
      ...i,
      grams: i.grams ?? null,
      source: i.source ?? source,
      myFoodId: i.myFoodId ?? null,
    })),
  };
}

export function upgradeReadinessV1(r: Row): Row {
  return { ...r, sleepPrefill: r.sleepPrefill ?? null, sleepMinutes: r.sleepMinutes ?? null, watchAlert: r.watchAlert ?? null };
}

export function upgradeSettingsV1(s: Row): Row {
  const w = appDefaults.water;
  return {
    ...s,
    water: s.water ?? { mlPerKg: w.mlPerKg, extraMlByLoadType: { ...w.extraMlByLoadType }, cupMl: w.cupMl, quickAddMl: w.quickAddMl },
    sync: s.sync ?? { token: null, lastPulledAt: null, lastReceivedAt: null },
  };
}

/** 第一版备份文件（version 1）→ 第二版格式；第二版文件原样返回 */
export function upgradeBackupJson(json: unknown): unknown {
  if (!json || typeof json !== 'object') return json;
  const b = json as { version?: unknown; tables?: Record<string, unknown> };
  if (b.version !== 1 || !b.tables) return json;
  const t = b.tables;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : v);
  return {
    ...b,
    version: 2,
    tables: {
      ...t,
      meals: Array.isArray(t.meals) ? (t.meals as Row[]).map(upgradeMealV1) : list(t.meals),
      readinessLogs: Array.isArray(t.readinessLogs) ? (t.readinessLogs as Row[]).map(upgradeReadinessV1) : list(t.readinessLogs),
      settings: Array.isArray(t.settings) ? (t.settings as Row[]).map(upgradeSettingsV1) : list(t.settings),
      myFoods: [],
      waterLogs: [],
      healthDaily: [],
    },
  };
}
