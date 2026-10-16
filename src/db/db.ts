import Dexie, { type EntityTable, type Transaction } from 'dexie';
import type {
  BasketballLog,
  BodyWeight,
  DayMove,
  HealthDaily,
  Meal,
  MyFood,
  ProgramRecord,
  ReadinessLog,
  Session,
  SetLog,
  Settings,
  WaterLog,
} from '../schema/userData';
import { upgradeMealV1, upgradeReadinessV1, upgradeSettingsV1 } from './upgrade';

/**
 * 索引只列查询要用的字段；布尔值不能做 IndexedDB 索引（如 meals.isFavorite），在内存里过滤。
 * 改表结构时新增 version(n)，不要改旧版本。
 */
export class AppDB extends Dexie {
  sessions!: EntityTable<Session, 'id'>;
  setLogs!: EntityTable<SetLog, 'id'>;
  basketballLogs!: EntityTable<BasketballLog, 'id'>;
  readinessLogs!: EntityTable<ReadinessLog, 'id'>;
  bodyWeights!: EntityTable<BodyWeight, 'date'>;
  meals!: EntityTable<Meal, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  dayMoves!: EntityTable<DayMove, 'id'>;
  programs!: EntityTable<ProgramRecord, 'id'>;
  myFoods!: EntityTable<MyFood, 'id'>;
  waterLogs!: EntityTable<WaterLog, 'id'>;
  healthDaily!: EntityTable<HealthDaily, 'date'>;

  constructor(name = 'exercise-diet-app') {
    super(name);
    // 第一版
    this.version(1).stores({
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
    // 第二版：个人食物库、喝水、健康数据；旧记录补上新字段
    this.version(2)
      .stores({
        myFoods: 'id, nameKey, barcode, lastUsedAt',
        waterLogs: 'id, date, at',
        healthDaily: 'date',
      })
      .upgrade(async (tx: Transaction) => {
        await tx.table('meals').toCollection().modify((m: Record<string, unknown>) => {
          Object.assign(m, upgradeMealV1(m));
        });
        await tx.table('readinessLogs').toCollection().modify((r: Record<string, unknown>) => {
          Object.assign(r, upgradeReadinessV1(r));
        });
        await tx.table('settings').toCollection().modify((s: Record<string, unknown>) => {
          Object.assign(s, upgradeSettingsV1(s));
        });
      });
  }
}
