/**
 * program.json 的跨字段检查（zod 只管单个字段的形状）。
 * 导入别的计划时也走这里：parseProgram 通过才允许入库。
 */
import { addDays, diffDays, weekdayIndex, WEEKDAYS } from '../lib/date';
import { resolveAllSlots } from '../domain/program';
import { ProgramSchema, type Program, type Slot } from './program';

export class ProgramValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`计划数据有 ${issues.length} 处问题：\n- ${issues.join('\n- ')}`);
  }
}

export function parseProgram(input: unknown): Program {
  const result = ProgramSchema.safeParse(input);
  if (!result.success) {
    throw new ProgramValidationError(result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const issues = validateProgram(result.data);
  if (issues.length > 0) throw new ProgramValidationError(issues);
  return result.data;
}

export function validateProgram(p: Program): string[] {
  const issues: string[] = [];
  const err = (msg: string) => issues.push(msg);
  const allTags = new Set(Object.values(p.exercises).flatMap((e) => e.tags));
  const toggleIds = new Set(p.rules.toggles.map((t) => t.id));

  // ---- 动作库 ----
  for (const [id, ex] of Object.entries(p.exercises)) {
    if (ex.type === 'strength' && !ex.bodyRegion) err(`动作 ${id}: strength 必须有 bodyRegion`);
    if (ex.type !== 'strength' && ex.bodyRegion) err(`动作 ${id}: 只有 strength 可以有 bodyRegion`);
    if ((ex.type === 'plyo') !== ex.jumpContacts > 0) err(`动作 ${id}: plyo 必须 jumpContacts > 0，其他类型必须为 0`);
    if (ex.autoProgress && (ex.type !== 'strength' || ex.isBodyweight)) err(`动作 ${id}: 只有非自重的 strength 可以 autoProgress`);
    if (ex.autoProgress && ex.bodyRegion === 'core') err(`动作 ${id}: core 动作没有加重步长，不能 autoProgress`);
  }

  // ---- 训练日与槽位 ----
  const checkSlot = (where: string, slot: Slot) => {
    if (!p.exercises[slot.exerciseId]) err(`${where}: 动作 ${slot.exerciseId} 不存在`);
    for (const alt of slot.alternatives) if (!p.exercises[alt]) err(`${where}: 备选动作 ${alt} 不存在`);
  };
  for (const [dayId, day] of Object.entries(p.days)) {
    const ids = new Set<string>();
    for (const slot of day.slots) {
      if (ids.has(slot.id)) err(`训练日 ${dayId}: 槽位 id ${slot.id} 重复`);
      ids.add(slot.id);
      checkSlot(`训练日 ${dayId}.${slot.id}`, slot);
    }
    if (day.kind === 'training' && day.slots.length === 0) err(`训练日 ${dayId}: 没有动作`);
    if (day.kind !== 'training' && day.slots.length > 0) err(`${dayId}: 休息日 / 比赛日不应有动作槽位`);
  }

  // ---- 日程与周次 ----
  for (const [name, schedule] of Object.entries(p.schedules)) {
    for (const wd of WEEKDAYS) if (!p.days[schedule[wd]]) err(`日程 ${name}.${wd}: 训练日 ${schedule[wd]} 不存在`);
  }
  if (weekdayIndex(p.startDate) !== 0) err(`startDate ${p.startDate} 不是周一`);
  p.weeks.forEach((w, i) => {
    if (w.week !== i + 1) err(`weeks[${i}]: 周次应为 ${i + 1}`);
    const expected = addDays(p.startDate, i * 7);
    if (w.startDate !== expected) err(`W${w.week}: startDate 应为 ${expected}`);
    if (!p.schedules[w.schedule]) err(`W${w.week}: 日程 ${w.schedule} 不存在`);
  });
  const expectedEnd = addDays(p.startDate, p.weeks.length * 7 - 1);
  if (p.endDate !== expectedEnd) err(`endDate 应为 ${expectedEnd}（${p.weeks.length} 周）`);
  if (p.gameDate) {
    const offset = diffDays(p.startDate, p.gameDate);
    const week = p.weeks[Math.floor(offset / 7)];
    const dayId = week ? p.schedules[week.schedule]?.[WEEKDAYS[offset % 7]!] : undefined;
    if (offset < 0 || !dayId || p.days[dayId]?.kind !== 'game') err(`gameDate ${p.gameDate} 在日程里不是比赛日`);
  }

  // ---- 按周覆盖 ----
  const seen = new Set<string>();
  for (const o of p.weekOverrides) {
    const day = p.days[o.dayId];
    if (!day) {
      err(`覆盖 ${o.dayId}.${o.slotId}: 训练日不存在`);
      continue;
    }
    if (!day.slots.some((s) => s.id === o.slotId)) err(`覆盖 ${o.dayId}.${o.slotId}: 槽位不存在`);
    for (const wk of o.weeks) {
      const week = p.weeks.find((w) => w.week === wk);
      if (!week) err(`覆盖 ${o.dayId}.${o.slotId}: W${wk} 不存在`);
      else if (!Object.values(p.schedules[week.schedule] ?? {}).includes(o.dayId)) err(`覆盖 ${o.dayId}.${o.slotId}: W${wk} 的日程里没有 ${o.dayId}`);
      const key = `${wk}|${o.dayId}|${o.slotId}`;
      if (seen.has(key)) err(`覆盖 ${o.dayId}.${o.slotId}: W${wk} 被覆盖了不止一次`);
      seen.add(key);
    }
  }

  // ---- 每周每天解析后的处方必须有可执行的量 ----
  for (const week of p.weeks) {
    const schedule = p.schedules[week.schedule];
    if (!schedule) continue;
    for (const dayId of new Set(Object.values(schedule))) {
      const day = p.days[dayId];
      // 引用错误上面已经报过，这里跳过，避免解析时抛异常
      if (!day || day.slots.some((s) => !p.exercises[s.exerciseId])) continue;
      for (const slot of resolveAllSlots(p, week.week, dayId)) {
        const rx = slot.prescription;
        const where = `W${week.week} ${dayId}.${slot.slotId}`;
        if (rx.reps === undefined && rx.distanceM === undefined && rx.segmentsM === undefined && rx.durationMin === undefined && rx.holdSec === undefined) {
          err(`${where}: 处方没有次数 / 距离 / 时长`);
        }
        if (slot.exercise.type === 'strength' && slot.exercise.autoProgress && rx.reps === undefined) err(`${where}: 自动加重的动作必须有目标次数`);
        if (rx.parts && rx.durationMin) {
          const sumMin = rx.parts.reduce((s, part) => s + part.durationMin.min, 0);
          const sumMax = rx.parts.reduce((s, part) => s + part.durationMin.max, 0);
          if (sumMin !== rx.durationMin.min || sumMax !== rx.durationMin.max) err(`${where}: parts 时长之和与 durationMin 不一致`);
        }
      }
    }
  }

  // ---- 规则参数 ----
  for (const key of Object.keys(p.rules.jumpBudget.byWeek)) {
    if (!p.weeks.some((w) => String(w.week) === key)) err(`jumpBudget: W${key} 不存在`);
  }
  for (const tag of [...p.rules.adjustments.yellow.cancelTags, ...p.rules.basketball.intenseFullCourtNextDay.cancelTags, p.rules.rsaStop.tag]) {
    if (!allTags.has(tag)) err(`规则引用的标签 ${tag} 没有任何动作使用`);
  }
  for (const opt of p.rules.adjustments.red.options) for (const slot of opt.slots) checkSlot(`RED 选项 ${opt.id}`, slot);
  for (const slot of p.rules.basketball.intenseFullCourtNextDay.replacementSlots) checkSlot('周五全场后的恢复内容', slot);
  for (const s of p.rules.substitutions) {
    if (!toggleIds.has(s.toggle)) err(`替换规则: 开关 ${s.toggle} 不存在`);
    if (!p.exercises[s.exerciseId]) err(`替换规则: 动作 ${s.exerciseId} 不存在`);
    if (!p.exercises[s.replaceWith]) err(`替换规则: 动作 ${s.replaceWith} 不存在`);
  }
  // 计划里用到的、依赖某个开关所缺资源的动作，必须有对应替换
  const usedExerciseIds = new Set(Object.values(p.days).flatMap((d) => d.slots.map((s) => s.exerciseId)));
  for (const t of p.rules.toggles) {
    for (const id of usedExerciseIds) {
      const ex = p.exercises[id];
      if (!ex) continue;
      const affected = (t.missingEquipment && ex.requiresEquipment.includes(t.missingEquipment)) || (t.missingPartner && ex.requiresPartner);
      if (affected && !p.rules.substitutions.some((s) => s.toggle === t.id && s.exerciseId === id)) {
        err(`开关 ${t.id}: 动作 ${id} 受影响但没有替换规则`);
      }
    }
  }
  const basketballTypes = new Set(p.rules.basketball.types.map((t) => t.id));
  for (const t of p.rules.basketball.replaceTrainingDay.types) if (!basketballTypes.has(t)) err(`篮球替换规则: 类型 ${t} 不存在`);
  const { decrease } = p.rules.progression;
  if (!decrease.options.includes(decrease.default)) err('progression.decrease.default 不在 options 里');

  return issues;
}
