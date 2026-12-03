/**
 * 预置计划：已经按 App 格式整理好的训练计划，在设置里或计划结束卡片上一键导入。
 * 计划文件按需加载，不进首屏包。导入时可以选从哪个周一开始，所有周次跟着平移。
 */
import { addDays, todayLocal, weekdayIndex, type IsoDate } from '../lib/date';

export type Preset = {
  id: string;
  name: string;
  summary: string;
  weeks: number;
  /** 原始计划 JSON（未校验） */
  load: () => Promise<unknown>;
};

export const PRESETS: Preset[] = [
  {
    id: 'fatloss-8w',
    name: '8 周减脂训练',
    summary: '每周 4 次力量（下肢 A / 上肢 A / 下肢 B / 上肢 B）+ 周三游泳 + 周六篮球；第 4 周减载，第 8 周复测。',
    weeks: 8,
    load: () => import('./presets/fatloss-8w.json').then((m) => m.default),
  },
];

type RawProgram = { startDate: string; endDate: string; gameDate: string | null; weeks: { startDate: string }[] };

/** 把计划整体挪到从 monday 开始（monday 必须是周一）；返回新对象，不改原数据 */
export function shiftProgramStart<T>(raw: T, monday: IsoDate): T {
  const copy = structuredClone(raw) as T & RawProgram;
  const offset = (Date.parse(monday) - Date.parse(copy.startDate)) / 86_400_000;
  copy.startDate = monday;
  copy.endDate = addDays(copy.endDate, offset);
  if (copy.gameDate) copy.gameDate = addDays(copy.gameDate, offset);
  copy.weeks = copy.weeks.map((w, i) => ({ ...w, startDate: addDays(monday, i * 7) }));
  return copy;
}

/** 本周一和下周一 */
export function startChoices(today: IsoDate = todayLocal()): { thisMonday: IsoDate; nextMonday: IsoDate } {
  const thisMonday = addDays(today, -weekdayIndex(today));
  return { thisMonday, nextMonday: addDays(thisMonday, 7) };
}
