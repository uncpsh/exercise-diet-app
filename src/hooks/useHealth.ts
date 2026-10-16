/** 某天的睡眠 / 手表数据，加上前 30 天（算基线、手表提示、趋势用）和同步状态 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { appDefaults } from '../schema/appDefaults';
import { addDays, type IsoDate } from '../lib/date';
import type { HealthDaily, Settings } from '../schema/userData';

export interface HealthView {
  day: HealthDaily | undefined;
  /** date − 30 天 … date（含当天），按日期升序 */
  history: HealthDaily[];
  sync: Settings['sync'] | undefined;
}

export function useHealth(date: IsoDate): HealthView | undefined {
  return useLiveQuery(async () => {
    const [history, settings] = await Promise.all([
      db.healthDaily.where('date').between(addDays(date, -appDefaults.health.trendDays), date, true, true).toArray(),
      db.settings.get('singleton'),
    ]);
    return { day: history.find((d) => d.date === date), history, sync: settings?.sync };
  }, [date]);
}
