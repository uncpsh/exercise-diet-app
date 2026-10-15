/** 某一天的饮食：目标（随当天负荷类型变化）、已记录的餐、合计 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { program } from '../data/program';
import { addDays, type IsoDate } from '../lib/date';
import { dailyTarget, dietLoadType, mealTotals, type DietTarget, type Totals } from '../domain/diet';
import type { DayData } from './useDayData';
import type { BodyWeight, Meal, Settings } from '../schema/userData';

export interface DietDay {
  settings: Settings | undefined;
  meals: Meal[];
  totals: Totals;
  target: DietTarget | null;
  todayWeight: BodyWeight | undefined;
}

export function useDiet(date: IsoDate, day: DayData | undefined): DietDay | undefined {
  const raw = useLiveQuery(async () => {
    const [settings, meals, weights] = await Promise.all([
      db.settings.get('singleton'),
      db.meals.where('date').equals(date).toArray(),
      db.bodyWeights.where('date').between(addDays(date, -13), date, true, true).toArray(),
    ]);
    return { settings, meals, weights };
  }, [date]);

  return useMemo(() => {
    if (!raw || !day) return undefined;
    const load = dietLoadType(program, day.eff, day.session, day.basketballOnDay);
    const target = raw.settings ? dailyTarget(raw.settings, raw.weights, date, load) : null;
    const meals = [...raw.meals].sort((a, b) => a.createdAt - b.createdAt);
    return { settings: raw.settings, meals, totals: mealTotals(meals), target, todayWeight: raw.weights.find((w) => w.date === date) };
  }, [raw, day, date]);
}
