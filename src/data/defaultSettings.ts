import type { Settings } from '../schema/userData';
import { program } from './program';

/** 第一次打开 App 时写入的设置；饮食系数均可在设置页改 */
export function createDefaultSettings(now: number): Settings {
  return {
    id: 'singleton',
    activeProgramId: program.id,
    profile: null,
    diet: {
      loadFactors: { high: 1.8, low: 1.6, rest: 1.45, taper: 1.6, game: 1.8 },
      goalFactors: { maintain: 1.0, bulk: 1.1, cut: 0.85 },
      proteinPerKg: 1.8,
      weightAvgDays: 7,
    },
    incrementKg: {},
    saveThumbnails: true,
    updatedAt: now,
  };
}
