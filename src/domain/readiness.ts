/** 开练前状态检查 → 颜色（PDF 第 6 页 / SPEC 4.2） */
import type { ReadinessColor, Rules } from '../schema/program';

export interface CheckinAnswers {
  sleep: 'normal' | 'poor';
  soreness: number;
  painOrLimp: boolean;
  illOrSevereFatigue: boolean;
  /** 热身后才知道；问卷阶段为 null */
  warmupFeel: 'light' | 'heavy' | null;
  /** 有手表提示（HRV 偏低 / 静息心率偏高）且我没有选择忽略（第二版，SPEC 8.4） */
  watchAlert?: boolean;
}

export function readinessReasons(rules: Rules['readiness'], a: CheckinAnswers): { color: ReadinessColor; reasons: string[] } {
  const red: string[] = [];
  if (rules.red.onPainOrLimp && a.painOrLimp) red.push('疼痛改变动作或跛行');
  if (rules.red.onIllnessOrSevereFatigue && a.illOrSevereFatigue) red.push('生病或严重疲劳');
  if (a.soreness >= rules.red.sorenessAtLeast) red.push(`腿部酸痛 ${a.soreness}/10`);
  if (red.length) return { color: 'RED', reasons: red };

  const yellow: string[] = [];
  if (rules.yellow.onPoorSleep && a.sleep === 'poor') yellow.push('睡眠明显不足');
  if (a.soreness >= rules.yellow.sorenessAtLeast) yellow.push(`腿部酸痛 ${a.soreness}/10`);
  if (rules.yellow.onHeavyWarmup && a.warmupFeel === 'heavy') yellow.push('热身沉重');
  if (rules.yellow.onWatchAlert && a.watchAlert) yellow.push('手表数据提示状态偏低');
  if (yellow.length) return { color: 'YELLOW', reasons: yellow };

  return { color: 'GREEN', reasons: [] };
}

export function readinessColor(rules: Rules['readiness'], a: CheckinAnswers): ReadinessColor {
  return readinessReasons(rules, a).color;
}
