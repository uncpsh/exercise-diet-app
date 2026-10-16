/**
 * 数据读写。页面通过 dexie-react-hooks 的 useLiveQuery 读，写都走这里的函数，
 * 这样「修改历史 → 建议自动更新」靠 liveQuery 自动完成。
 */
import { AppDB } from './db';
import { newId } from '../lib/id';
import { program } from '../data/program';
import { createDefaultSettings } from '../data/defaultSettings';
import { applyMove } from '../domain/calendar';
import type { IsoDate } from '../lib/date';
import type { BasketballLog, DayMove, HealthDaily, Meal, Nutrition, ReadinessLog, Session, SetLog, Settings, WaterLog } from '../schema/userData';
import { emptyHealthDay, manualSleep, mergeSynced, type SyncedDay } from '../domain/health';
import { lastWaterLog } from '../domain/water';
import { mergeIntoLibrary, nameKeyOf } from '../domain/nutrition';

export const db = new AppDB();

// ---------------- settings ----------------

export async function ensureSettings(): Promise<Settings> {
  const existing = await db.settings.get('singleton');
  if (existing) return existing;
  const s = createDefaultSettings(Date.now());
  await db.settings.put(s);
  return s;
}

export async function updateSettings(patch: Partial<Omit<Settings, 'id'>>): Promise<void> {
  const current = await ensureSettings();
  await db.settings.put({ ...current, ...patch, updatedAt: Date.now() });
}

// ---------------- sessions ----------------

function blankSession(date: IsoDate, week: number, dayId: string, status: Session['status']): Session {
  const now = Date.now();
  return {
    id: newId(),
    date,
    programId: program.id,
    week,
    dayId,
    readiness: null,
    readinessLogId: null,
    redOptionId: null,
    toggles: {},
    slotChoices: {},
    colorChanges: [],
    slotStates: {},
    stage: 'checkin',
    cursor: null,
    restTimer: null,
    startedAt: null,
    endedAt: null,
    durationMin: null,
    sessionRpe: null,
    legSoreness: null,
    status,
    basketballLogId: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function sessionsOn(date: IsoDate): Promise<Session[]> {
  return db.sessions.where('date').equals(date).toArray();
}

/** 训练开始前在今天页改开关 / 删跳跃时，先建一条 planned 记录 */
export async function getOrCreatePlannedSession(date: IsoDate, week: number, dayId: string): Promise<Session> {
  const existing = (await sessionsOn(date)).find((s) => s.dayId === dayId && (s.status === 'planned' || s.status === 'in_progress'));
  if (existing) return existing;
  const s = blankSession(date, week, dayId, 'planned');
  await db.sessions.add(s);
  return s;
}

export async function startSession(date: IsoDate, week: number, dayId: string): Promise<Session> {
  const planned = (await sessionsOn(date)).find((s) => s.dayId === dayId && s.status === 'planned');
  const now = Date.now();
  if (planned) {
    const started: Session = { ...planned, status: 'in_progress', stage: 'checkin', startedAt: now, updatedAt: now };
    await db.sessions.put(started);
    return started;
  }
  const s: Session = { ...blankSession(date, week, dayId, 'in_progress'), startedAt: now };
  await db.sessions.add(s);
  return s;
}

export async function updateSession(id: string, patch: Partial<Omit<Session, 'id'>>): Promise<void> {
  await db.sessions.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteSession(id: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.setLogs, db.readinessLogs, async () => {
    await db.setLogs.where('sessionId').equals(id).delete();
    await db.readinessLogs.where('sessionId').equals(id).delete();
    await db.sessions.delete(id);
  });
}

/** 刷新 / 重开 App 时要恢复的训练：只恢复最近 12 小时内还在动的（几天前忘了结束的不强行跳转，今天页 / 日历里仍可继续） */
export async function activeSession(now = Date.now()): Promise<Session | undefined> {
  const list = await db.sessions.where('status').equals('in_progress').toArray();
  return list
    .filter((s) => s.stage !== 'done' && s.programId === program.id && now - s.updatedAt < 12 * 3_600_000)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

// ---------------- set logs ----------------

export async function addSetLog(log: Omit<SetLog, 'id' | 'loggedAt'>): Promise<SetLog> {
  const full: SetLog = { ...log, id: newId(), loggedAt: Date.now() };
  await db.setLogs.add(full);
  return full;
}

export async function updateSetLog(id: string, patch: Partial<Omit<SetLog, 'id'>>): Promise<void> {
  await db.setLogs.update(id, patch);
}

export async function deleteSetLog(id: string): Promise<void> {
  await db.setLogs.delete(id);
}

// ---------------- readiness ----------------

export async function saveReadinessLog(log: Omit<ReadinessLog, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<ReadinessLog> {
  const now = Date.now();
  const existing = log.id ? await db.readinessLogs.get(log.id) : undefined;
  const full: ReadinessLog = { ...log, id: log.id ?? newId(), createdAt: existing?.createdAt ?? now, updatedAt: now };
  await db.readinessLogs.put(full);
  return full;
}

// ---------------- basketball ----------------

export async function saveBasketballLog(log: Omit<BasketballLog, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<BasketballLog> {
  const now = Date.now();
  const existing = log.id ? await db.basketballLogs.get(log.id) : undefined;
  const full: BasketballLog = { ...log, id: log.id ?? newId(), createdAt: existing?.createdAt ?? now, updatedAt: now };
  await db.basketballLogs.put(full);
  return full;
}

export async function deleteBasketballLog(id: string): Promise<void> {
  await db.transaction('rw', db.basketballLogs, db.sessions, async () => {
    await db.basketballLogs.delete(id);
    // 被这条篮球替换掉的训练日恢复为未记录
    const replaced = await db.sessions.filter((s) => s.basketballLogId === id).toArray();
    for (const s of replaced) await db.sessions.delete(s.id);
  });
}

/** 训练日已有高强度队训 / 比赛：确认后当天训练记为「被篮球替换」 */
export async function replaceDayWithBasketball(date: IsoDate, week: number, dayId: string, logId: string): Promise<void> {
  const now = Date.now();
  const current = (await sessionsOn(date)).find((s) => s.status === 'planned' || s.status === 'in_progress');
  const base = current ?? blankSession(date, week, dayId, 'replaced_by_basketball');
  await db.sessions.put({ ...base, dayId, status: 'replaced_by_basketball', stage: 'done', basketballLogId: logId, restTimer: null, endedAt: now, updatedAt: now });
}

// ---------------- day moves ----------------

export async function movesInWeek(week: number): Promise<DayMove[]> {
  return db.dayMoves.where('[programId+week]').equals([program.id, week]).toArray();
}

export async function moveDay(week: number, dayId: string, fromDate: IsoDate, toDate: IsoDate): Promise<void> {
  const existing = await movesInWeek(week);
  const move: DayMove = { id: newId(), programId: program.id, week, dayId, fromDate, toDate, createdAt: Date.now() };
  const next = applyMove(existing, move);
  await db.transaction('rw', db.dayMoves, async () => {
    for (const m of next) await db.dayMoves.put(m);
  });
}

export async function undoMove(id: string): Promise<void> {
  await db.dayMoves.delete(id);
}

// ---------------- meals ----------------

export async function saveMeal(meal: Omit<Meal, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<Meal> {
  const now = Date.now();
  const existing = meal.id ? await db.meals.get(meal.id) : undefined;
  const full: Meal = { ...meal, id: meal.id ?? newId(), createdAt: existing?.createdAt ?? now, updatedAt: now };
  await db.meals.put(full);
  return full;
}

export async function deleteMeal(id: string): Promise<void> {
  await db.meals.delete(id);
}

export async function setMealFavorite(id: string, isFavorite: boolean): Promise<void> {
  await db.meals.update(id, { isFavorite, updatedAt: Date.now() });
}

// ---------------- body weight ----------------

/** 每天一条，再记则覆盖 */
export async function saveBodyWeight(date: IsoDate, weightKg: number): Promise<void> {
  await db.bodyWeights.put({ date, weightKg, updatedAt: Date.now() });
}

export async function deleteBodyWeight(date: IsoDate): Promise<void> {
  await db.bodyWeights.delete(date);
}

// ---------------- 个人食物库 ----------------

/** 保存一条食物时顺带存进个人食物库的额外信息（扫码、营养成分表、内置表给出的准确营养） */
export interface LibraryExtra {
  nutrition?: Nutrition;
  serving?: { label: string; grams: number | null } | null;
  barcode?: string | null;
  builtinId?: string | null;
}

/**
 * 新记一餐：每条食物存进个人食物库（同名合并、使用次数 +1），并把条目关联到库里那一条，再保存这一餐。
 * 编辑已有的餐不调用这个（不重复计次）。
 */
export async function saveNewMealWithLibrary(
  meal: Omit<Meal, 'id' | 'createdAt' | 'updatedAt'>,
  extras: Record<string, LibraryExtra>,
): Promise<Meal> {
  const now = Date.now();
  return db.transaction('rw', db.meals, db.myFoods, async () => {
    const items = [];
    for (const item of meal.items) {
      const byId = item.myFoodId ? await db.myFoods.get(item.myFoodId) : undefined;
      const existing = byId ?? (await db.myFoods.where('nameKey').equals(nameKeyOf(item.name)).first()) ?? null;
      const merged = mergeIntoLibrary(existing, item, { id: newId(), now, ...extras[item.id] });
      await db.myFoods.put(merged);
      items.push({ ...item, myFoodId: merged.id });
    }
    const full: Meal = { ...meal, items, id: newId(), createdAt: now, updatedAt: now };
    await db.meals.put(full);
    return full;
  });
}

// ---------------- 喝水 ----------------

export async function addWater(date: IsoDate, ml: number, at = Date.now()): Promise<WaterLog> {
  const log: WaterLog = { id: newId(), date, at, ml: Math.round(ml), createdAt: Date.now() };
  await db.waterLogs.add(log);
  return log;
}

export async function updateWater(id: string, patch: Partial<Pick<WaterLog, 'ml' | 'at' | 'date'>>): Promise<void> {
  await db.waterLogs.update(id, patch);
}

export async function deleteWater(id: string): Promise<void> {
  await db.waterLogs.delete(id);
}

/** 撤销这一天最后记的一次 */
export async function undoLastWater(date: IsoDate): Promise<WaterLog | undefined> {
  const last = lastWaterLog(await db.waterLogs.where('date').equals(date).toArray());
  if (last) await db.waterLogs.delete(last.id);
  return last;
}

// ---------------- 睡眠与手表数据 ----------------

/** 把同步算出的每天数据写进 healthDaily；手动改过的项保留。返回有变化的天数 */
export async function applySyncedDays(days: ReadonlyMap<IsoDate, SyncedDay>, now = Date.now()): Promise<number> {
  return db.transaction('rw', db.healthDaily, async () => {
    let changed = 0;
    for (const [date, synced] of days) {
      const existing = await db.healthDaily.get(date);
      const merged = mergeSynced(existing, date, synced, now);
      if (merged === existing) continue;
      await db.healthDaily.put(merged);
      changed++;
    }
    return changed;
  });
}

async function patchHealthDay(date: IsoDate, patch: Partial<Omit<HealthDaily, 'date'>>): Promise<void> {
  await db.transaction('rw', db.healthDaily, async () => {
    const existing = (await db.healthDaily.get(date)) ?? emptyHealthDay(date);
    await db.healthDaily.put({ ...existing, ...patch });
  });
}

/** 手动填入睡 / 起床时间（HH:mm）；之后的同步不会覆盖 */
export async function saveManualSleep(date: IsoDate, bedtime: string, wake: string): Promise<void> {
  await patchHealthDay(date, { sleep: manualSleep(date, bedtime, wake, Date.now()) });
}

export async function saveManualSteps(date: IsoDate, count: number): Promise<void> {
  const now = Date.now();
  await patchHealthDay(date, { steps: { count: Math.max(0, Math.round(count)), asOf: now, source: 'manual', updatedAt: now } });
}

/** 去掉手动值，下次同步重新用手表数据 */
export async function clearHealthMetric(date: IsoDate, metric: 'sleep' | 'steps'): Promise<void> {
  await patchHealthDay(date, { [metric]: null });
}
