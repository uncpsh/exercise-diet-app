import Dexie, { type EntityTable } from 'dexie';
import type {
  BasketballLog,
  BodyWeight,
  DayMove,
  Meal,
  ProgramRecord,
  ReadinessLog,
  Session,
  SetLog,
  Settings,
} from '../schema/userData';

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

  constructor(name = 'exercise-diet-app') {
    super(name);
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
  }
}
