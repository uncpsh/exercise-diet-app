/**
 * 把 program.json 展开成逐周的处方表，方便和 plan.pdf 逐页对照。
 * 用法：npm run review:program  → 写入 docs/program-review.md
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { program } from '../src/data/program';
import { plannedJumpContacts, plannedWeeklyJumps, resolveAllSlots, resolveDay, type ResolvedSlot } from '../src/domain/program';
import { formatIntensity, formatRange, formatRest, formatVolume } from '../src/domain/format';
import { addDays, WEEKDAYS } from '../src/lib/date';
import type { Slot } from '../src/schema/program';

const TYPE_LABEL = { strength: '力量', plyo: '跳跃', sprint: '冲刺', cod: '变向', conditioning: '体能', skill: '技术', mobility: '活动度' } as const;
const LOAD_LABEL = { high: '高负荷', low: '低负荷', rest: '休息', taper: '赛前减量', game: '比赛' } as const;
const WEEKDAY_LABEL = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const REGULAR_WEEKS = program.weeks.filter((w) => w.schedule === 'regular').map((w) => w.week);

const out: string[] = [];
const line = (s = '') => out.push(s);
const cell = (s: string) => (s || '').replace(/\|/g, '\\|');
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

function slotDetail(s: Pick<ResolvedSlot, 'prescription' | 'exercise'>): string {
  const rx = s.prescription;
  const parts = [formatVolume(rx, s.exercise), formatIntensity(rx.intensity), formatRest(rx.restSec) && `休 ${formatRest(rx.restSec)}`];
  if (rx.repRestSec) parts.push(`次间休 ${formatRest(rx.repRestSec)}`);
  if (rx.restNote) parts.push(rx.restNote);
  if (rx.note) parts.push(rx.note);
  return parts.filter(Boolean).join(' · ');
}

function flags(s: ResolvedSlot): string {
  const e = s.exercise;
  const f = [TYPE_LABEL[e.type], s.priority === 'main' ? '主' : '辅'];
  if (e.bodyRegion) f.push({ upper: '上肢', lower: '下肢', core: '躯干' }[e.bodyRegion]);
  if (e.jumpContacts) f.push(`${e.jumpContacts} 跳/次`);
  if (e.requiresPartner) f.push('需同伴');
  if (e.requiresEquipment.includes('hex_bar')) f.push('需六角杠');
  if (e.tags.length) f.push(e.tags.join('/'));
  return f.join(' · ');
}

line('# program.json 审阅表');
line();
line('> 由 `npm run review:program` 从 `src/data/program.json` 自动生成，请对照 `plan.pdf` 检查。');
line('> **加粗** = 该周被按周覆盖改过；「—」= 当周不做。');
line();

// ---- 总览 ----
line(`## 计划总览：${program.name}`);
line();
line(`起止 ${program.startDate} – ${program.endDate}，比赛日 ${program.gameDate}`);
line();
line('| 周次 | 日期 | 日程 | 计划独立跳跃 | 预算 | 说明 |');
line('|---|---|---|---|---|---|');
for (const w of program.weeks) {
  const budget = program.rules.jumpBudget.byWeek[String(w.week)];
  line(`| W${w.week} | ${md(w.startDate)}–${md(addDays(w.startDate, 6))} | ${w.schedule === 'regular' ? '常规周' : '比赛周'} | ${plannedWeeklyJumps(program, w.week)} | ${budget ?? '无（只显示累计）'} | ${cell([w.label, ...w.notes].filter(Boolean).join('；'))} |`);
}
line();
line('| 周次 | ' + WEEKDAY_LABEL.join(' | ') + ' |');
line('|---|' + WEEKDAY_LABEL.map(() => '---').join('|') + '|');
for (const w of program.weeks) {
  const schedule = program.schedules[w.schedule]!;
  line(`| W${w.week} | ` + WEEKDAYS.map((wd) => {
    const day = program.days[schedule[wd]]!;
    return `${day.label}<br>${LOAD_LABEL[day.loadType]}`;
  }).join(' | ') + ' |');
}
line();

// ---- 常规周训练日：每个槽位 × 每周 ----
function renderDayHeader(dayId: string) {
  const day = program.days[dayId]!;
  line(`## ${day.label} · ${day.title}（${day.src}）`);
  line();
  line([LOAD_LABEL[day.loadType], day.durationMin && `${formatRange(day.durationMin)} 分钟`].filter(Boolean).join('｜'));
  line();
  if (day.warmup) {
    line(`**热身 ${formatRange(day.warmup.durationMin)} 分钟**${day.warmup.steps.length ? '：' + day.warmup.steps.join(' → ') : '（PDF 未列步骤）'}`);
    line();
  }
}
function renderDayFooter(dayId: string) {
  const day = program.days[dayId]!;
  if (day.cooldown.length) line(`**结束**：${day.cooldown.join('；')}`), line();
  if (day.notes.length) {
    line('**当日要点**');
    line();
    for (const n of day.notes) line(`- ${n}`);
    line();
  }
}

for (const dayId of ['A', 'B', 'C', 'D', 'E']) {
  renderDayHeader(dayId);
  line('| 动作 | 属性 | ' + REGULAR_WEEKS.map((w) => `W${w}`).join(' | ') + ' |');
  line('|---|---|' + REGULAR_WEEKS.map(() => '---').join('|') + '|');
  const base = program.days[dayId]!.slots;
  base.forEach((slot: Slot, i) => {
    const perWeek = REGULAR_WEEKS.map((w) => resolveAllSlots(program, w, dayId)[i]!);
    const first = perWeek.find((s) => s.enabled) ?? perWeek[0]!;
    const names = [...new Set(perWeek.filter((s) => s.enabled).map((s) => s.name))];
    const altNames = slot.alternatives.map((a) => program.exercises[a]!.name).filter((n) => !(names[0] ?? '').includes(n));
    const alt = altNames.length ? `（可换：${altNames.join('、')}）` : '';
    const cells = perWeek.map((s) => {
      if (!s.enabled) return s.override ? '**—**' : '—';
      const text = cell(slotDetail(s) + (names.length > 1 && s.name !== names[0] ? `<br>（${s.name}）` : ''));
      return s.override ? `**${text}**` : text;
    });
    line(`| ${cell(names[0] ?? first.name)}${alt} | ${flags(first)} | ${cells.join(' | ')} |`);
  });
  line();
  renderDayFooter(dayId);
}

// ---- 比赛周 ----
line('## W6 比赛周（p6）');
line();
for (const dayId of ['T1', 'T2', 'T4', 'T5']) {
  renderDayHeader(dayId);
  line('| 动作 | 属性 | 处方 |');
  line('|---|---|---|');
  for (const s of resolveDay(program, 6, dayId)) {
    const alt = s.alternatives.length ? `（可换：${s.alternatives.map((a) => program.exercises[a]!.name).join('、')}）` : '';
    line(`| ${cell(s.name)}${alt} | ${flags(s)} | ${cell(slotDetail(s))} |`);
  }
  line();
  renderDayFooter(dayId);
}
for (const dayId of ['REST', 'GAME']) {
  renderDayHeader(dayId);
  renderDayFooter(dayId);
}

// ---- 跳跃明细 ----
line('## 独立跳跃明细（每周按计划）');
line();
line('| 周次 | 明细 | 合计 |');
line('|---|---|---|');
for (const w of program.weeks) {
  const schedule = program.schedules[w.schedule]!;
  const items: string[] = [];
  for (const dayId of Object.values(schedule)) {
    for (const s of resolveDay(program, w.week, dayId)) {
      const n = plannedJumpContacts(s);
      if (n) items.push(`${program.days[dayId]!.label} ${s.name} ${n}`);
    }
  }
  line(`| W${w.week} | ${cell(items.join('；'))} | ${plannedWeeklyJumps(program, w.week)} |`);
}
line();

// ---- 动作库 ----
line('## 动作库');
line();
line('| id | 名称 | 类型 | 部位 | 分侧 | 自重 | 自动加重 | 跳/次 | 需同伴 | 器械 | 标签 |');
line('|---|---|---|---|---|---|---|---|---|---|---|');
const yes = (b: boolean) => (b ? '✓' : '');
for (const [id, e] of Object.entries(program.exercises)) {
  line(`| \`${id}\` | ${cell(e.name)} | ${TYPE_LABEL[e.type]} | ${e.bodyRegion ?? ''} | ${yes(e.perSide)} | ${yes(e.isBodyweight)} | ${yes(e.autoProgress)} | ${e.jumpContacts || ''} | ${yes(e.requiresPartner)} | ${e.requiresEquipment.join(', ')} | ${e.tags.join(', ')} |`);
}
line();

// ---- 规则 ----
const r = program.rules;
line('## 规则参数');
line();
line(`- **跳跃预算**：${Object.entries(r.jumpBudget.byWeek).map(([w, n]) => `W${w} ${n}`).join(' / ')}；${r.jumpBudget.note}`);
line(`- **状态颜色**：RED = 疼痛改变动作/跛行、生病/严重疲劳、或酸痛 ≥ ${r.readiness.red.sorenessAtLeast}；YELLOW = 睡眠明显不足、酸痛 ≥ ${r.readiness.yellow.sorenessAtLeast}、或热身沉重；否则 GREEN`);
const y = r.adjustments.yellow;
line(`- **YELLOW**：${y.volume.types.join('/')} 总量减约 ${y.volume.targetReducePct}%（${y.volume.minReducePct}–${y.volume.maxReducePct}%），优先减组，至少 ${y.volume.minSets} 组；strength 组数 × ${y.strength.setsFactor} 四舍五入、至少 ${y.strength.minSets} 组、RPE ≤ ${y.strength.rpeCap}；取消标签 ${y.cancelTags.join('、')}；${y.unchangedTypes.join('/')} 不变`);
line(`- **RED**：${r.adjustments.red.options.map((o) => `「${o.label}」→ session 记为 ${o.sessionStatus}，饮食负荷类型 ${o.dietLoadType ?? '不变'}`).join('；')}`);
line(`- **开关**：${r.toggles.map((t) => t.label + (t.note ? `（${t.note}）` : '')).join('；')}`);
for (const s of r.substitutions) {
  const patch = Object.keys(s.prescription).length ? `，补丁 ${JSON.stringify(s.prescription)}` : '';
  line(`  - ${r.toggles.find((t) => t.id === s.toggle)!.label}：${program.exercises[s.exerciseId]!.name} → ${s.name ?? program.exercises[s.replaceWith]!.name}${patch}。${s.note ?? ''}`);
}
const pr = r.progression;
line(`- **力量进阶**：达标 + 末组 ≤ RPE ${pr.increase.maxLastSetRpe} + 当天 ${pr.increase.requireReadiness} → 加重（上肢 ${pr.incrementKg.upper.min}–${pr.incrementKg.upper.max} kg，下肢 ${pr.incrementKg.lower.min}–${pr.incrementKg.lower.max} kg，默认步长 ${pr.incrementKg.upper.default} / ${pr.incrementKg.lower.default}）；末组 RPE ${pr.holdLastSetRpe} 保持；≥ RPE ${pr.decrease.minLastSetRpe} 减重 ${pr.decrease.loadPct}%（或少一组，默认减重）；W${pr.noIncreaseWeeks.join('、W')} 及加组周不加重`);
line(`- **冲刺停止**：连续 ${r.sprintStop.consecutive} 次比本节最快慢 ${r.sprintStop.slowerThanBestPct}% 以上；RSA 下降约 ${r.rsaStop.dropPct}% 提前停组；${r.lossOfControl.types.join('/')} 提供「${r.lossOfControl.label}」`);
const b = r.basketball;
line(`- **篮球**：${b.replaceTrainingDay.types.map((t) => b.types.find((x) => x.id === t)!.label).join('/')} 且（RPE ≥ ${b.replaceTrainingDay.rpeAtLeast} 或激烈全场）→「${b.replaceTrainingDay.message}」；周五激烈全场 → 周六取消 ${b.intenseFullCourtNextDay.cancelTags.join('、')}，改为 ${b.intenseFullCourtNextDay.replacementSlots.map((s) => `${s.name ?? program.exercises[s.exerciseId]!.name} ${formatVolume(s.prescription, program.exercises[s.exerciseId]!)}`).join(' + ')}；前 ${b.plyoWarning.withinHours} 小时有 RPE ≥ ${b.plyoWarning.rpeAtLeast} 篮球 →「${b.plyoWarning.message}」；计入每周负荷，不计跳跃预算；当天饮食负荷类型 → ${b.dietLoadType}`);
line();
line('## 全程要点');
line();
for (const n of program.notes) line(`- ${n}`);
line();

mkdirSync('docs', { recursive: true });
writeFileSync('docs/program-review.md', out.join('\n'));
console.log(`写入 docs/program-review.md（${out.length} 行），W1–W6 计划跳跃：${program.weeks.map((w) => plannedWeeklyJumps(program, w.week)).join(' / ')}`);
