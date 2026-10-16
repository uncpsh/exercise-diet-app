/** 某天的喝水：记录、合计、目标（和饮食用同一个负荷类型、同一个体重） */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { program } from '../data/program';
import { addDays, type IsoDate } from '../lib/date';
import { dietLoadType } from '../domain/diet';
import { lastWaterLog, waterTarget, waterTotal, type WaterTarget } from '../domain/water';
import type { DayData } from './useDayData';
import type { Settings, WaterLog } from '../schema/userData';

export interface WaterDay {
  logs: WaterLog[];
  total: number;
  target: WaterTarget | null;
  last: WaterLog | undefined;
  water: Settings['water'] | undefined;
}

export function useWater(date: IsoDate, day: DayData | undefined): WaterDay | undefined {
  const raw = useLiveQuery(async () => {
    const [settings, logs, weights] = await Promise.all([
      db.settings.get('singleton'),
      db.waterLogs.where('date').equals(date).toArray(),
      db.bodyWeights.where('date').between(addDays(date, -13), date, true, true).toArray(),
    ]);
    return { settings, logs, weights };
  }, [date]);

  return useMemo(() => {
    if (!raw || !day) return undefined;
    const s = raw.settings;
    const load = dietLoadType(program, day.eff, day.session, day.basketballOnDay);
    const target = s ? waterTarget(s.water, s.profile, raw.weights, date, load, s.diet.weightAvgDays) : null;
    const logs = [...raw.logs].sort((a, b) => a.at - b.at || a.createdAt - b.createdAt);
    return { logs, total: waterTotal(logs), target, last: lastWaterLog(logs), water: s?.water };
  }, [raw, day, date]);
}
