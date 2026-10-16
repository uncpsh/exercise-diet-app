import type { Settings } from '../schema/userData';
import { appDefaults } from '../schema/appDefaults';
import { program } from './program';

/** 第一次打开 App 时写入的设置；默认值来自 appDefaults.json，饮食和喝水参数都可在设置页改 */
export function createDefaultSettings(now: number): Settings {
  const { diet, water, thumbnails } = appDefaults;
  return {
    id: 'singleton',
    activeProgramId: program.id,
    profile: null,
    diet: {
      loadFactors: { ...diet.loadFactors },
      goalFactors: { ...diet.goalFactors },
      proteinPerKg: diet.proteinPerKg,
      weightAvgDays: diet.weightAvgDays,
    },
    water: { mlPerKg: water.mlPerKg, extraMlByLoadType: { ...water.extraMlByLoadType }, cupMl: water.cupMl, quickAddMl: water.quickAddMl },
    incrementKg: {},
    saveThumbnails: thumbnails.saveByDefault,
    sync: { token: null, lastPulledAt: null, lastReceivedAt: null },
    updatedAt: now,
  };
}
