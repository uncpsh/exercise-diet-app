/**
 * SPEC 第 8 节「训练相关单元测试」：日期映射、颜色判断、YELLOW / RED、时间不够、
 * 进阶规则、跳跃预算、篮球联动，以及挪训练日、中途改颜色。
 */
import { describe, expect, it } from 'vitest';
import { program } from '../data/program';
import { formatIntensity, formatRest, formatVolume } from './format';
import { activeSlots, buildSessionPlan, reduceVolume, type PlanContext, type PlannedSlot } from './adjust';
import { dayStatus, effectiveDay, moveCandidates, planPosition, primarySession } from './calendar';
import { readinessColor, type CheckinAnswers } from './readiness';
import { incrementFor, suggestLoad, type HistoryEntry } from './progression';
import { fullCourtDayBefore, plyoWarningLog, shouldStopSprint, totalJumpContacts, triggersReplaceDay, weeklyLoads } from './stats';
import { finishStatus, planCompletion, resolveDisplaySlots, slotUnits } from './sessionProgress';
import { makeBasketball, makeLog, makeMove, makeSession, strengthLogs } from './testUtils';
import type { ReadinessColor } from '../schema/program';
import type { SetLog } from '../schema/userData';

const rules = program.rules;

function plan(p: Omit<PlanContext, 'program'>) {
  return buildSessionPlan({ program, ...p });
}
function find(slots: PlannedSlot[], slotId: string) {
  const s = slots.find((x) => x.slotId === slotId);
  if (!s) throw new Error(`没有 ${slotId}`);
  return s;
}
const vol = (s: PlannedSlot) => formatVolume(s.prescription, s.exercise);

// ---------------------------------------------------------------- 日期映射
describe('日期映射', () => {
  const where = (date: string) => {
    const pos = planPosition(program, date);
    if (pos.status !== 'in') return pos.status;
    return `W${pos.week} ${pos.weekday} ${pos.scheduledDayId}`;
  };

  it('SPEC 用例', () => {
    expect(where('2026-09-20')).toBe('before');
    expect(where('2026-09-21')).toBe('W1 mon A');
    expect(where('2026-10-14')).toBe('W4 wed C');
    expect(where('2026-10-15')).toBe('W4 thu REST');
    expect(where('2026-10-26')).toBe('W6 mon T1');
    expect(where('2026-11-01')).toBe('W6 sun GAME');
    expect(program.days.GAME!.kind).toBe('game');
    expect(where('2026-11-02')).toBe('after');
  });
});

// ---------------------------------------------------------------- 颜色判断
describe('颜色判断', () => {
  const base: CheckinAnswers = { sleep: 'normal', soreness: 0, painOrLimp: false, illOrSevereFatigue: false, warmupFeel: 'light' };
  const color = (p: Partial<CheckinAnswers>) => readinessColor(rules.readiness, { ...base, ...p });

  it.each<[Partial<CheckinAnswers>, ReadinessColor]>([
    [{}, 'GREEN'],
    [{ soreness: 3 }, 'GREEN'],
    [{ warmupFeel: null }, 'GREEN'],
    [{ sleep: 'poor' }, 'YELLOW'],
    [{ soreness: 4 }, 'YELLOW'],
    [{ soreness: 6 }, 'YELLOW'],
    [{ warmupFeel: 'heavy' }, 'YELLOW'],
    [{ watchAlert: true }, 'YELLOW'],
    [{ watchAlert: false }, 'GREEN'],
    [{ watchAlert: true, painOrLimp: true }, 'RED'],
    [{ sleep: 'poor', warmupFeel: 'heavy', soreness: 5 }, 'YELLOW'],
    [{ soreness: 7 }, 'RED'],
    [{ soreness: 10 }, 'RED'],
    [{ painOrLimp: true }, 'RED'],
    [{ illOrSevereFatigue: true }, 'RED'],
    [{ painOrLimp: true, sleep: 'poor' }, 'RED'],
  ])('%j → %s', (answers, expected) => {
    expect(color(answers)).toBe(expected);
  });
});

// ---------------------------------------------------------------- YELLOW
describe('YELLOW 调整', () => {
  it('4×10 m 加速 → 2–3 组', () => {
    const s = find(plan({ week: 1, dayId: 'A', color: 'YELLOW' }).slots, 'accel_10');
    expect(s.prescription.sets).toBeGreaterThanOrEqual(2);
    expect(s.prescription.sets).toBeLessThanOrEqual(3);
    expect(s.adjusted).toBe(true);
    expect(formatVolume(s.original.prescription, s.exercise)).toBe('4×10 m');
  });

  it('跳跃 / 冲刺 / COD 每项都减 30–50%，且至少 1 组', () => {
    for (const [week, dayId] of [[1, 'A'], [2, 'A'], [3, 'A'], [4, 'C'], [5, 'C'], [3, 'E'], [6, 'T1'], [6, 'T5']] as const) {
      for (const s of plan({ week, dayId, color: 'YELLOW' }).slots) {
        if (!['plyo', 'sprint', 'cod'].includes(s.exercise.type) || s.removed) continue;
        const total = (rx: typeof s.prescription) => rx.sets * (rx.reps?.max ?? 1);
        const pct = 1 - total(s.prescription) / total(s.original.prescription);
        expect(s.prescription.sets).toBeGreaterThanOrEqual(1);
        if (total(s.original.prescription) > 1) {
          expect(pct, `W${week} ${dayId}.${s.slotId}`).toBeGreaterThanOrEqual(0.3 - 1e-9);
          expect(pct, `W${week} ${dayId}.${s.slotId}`).toBeLessThanOrEqual(0.5 + 1e-9);
        }
      }
    }
  });

  it('优先减组数；只有 1 组时才减次数', () => {
    const cfg = rules.adjustments.yellow.volume;
    expect(reduceVolume({ sets: 2, reps: { min: 8, max: 8 } }, cfg)).toEqual({ sets: 1, reps: { min: 8, max: 8 } });
    expect(reduceVolume({ sets: 5, distanceM: 10 }, cfg)).toEqual({ sets: 3, distanceM: 10 });
    expect(reduceVolume({ sets: 1, reps: { min: 2, max: 2 } }, cfg)).toEqual({ sets: 1, reps: { min: 1, max: 1 } });
    expect(reduceVolume({ sets: 1, distanceM: 10 }, cfg)).toEqual({ sets: 1, distanceM: 10 });
  });

  it('3×3 深蹲 → 2 组，RPE ≤ 7', () => {
    const s = find(plan({ week: 1, dayId: 'A', color: 'YELLOW' }).slots, 'squat');
    expect(vol(s)).toBe('2×3');
    expect(s.prescription.intensity!.rpe!.max).toBeLessThanOrEqual(7);
    expect(formatIntensity(s.prescription.intensity)).toBe('RPE 7');
  });

  it('力量组数 × 2/3 四舍五入，至少 1 组', () => {
    const p = plan({ week: 3, dayId: 'A', color: 'YELLOW' }).slots;
    expect(vol(find(p, 'squat'))).toBe('3×3'); // 4 组 → 3
    expect(vol(find(p, 'rdl'))).toBe('1×5'); // 2 组 → 1
    expect(vol(find(plan({ week: 5, dayId: 'A', color: 'YELLOW' }).slots, 'rdl'))).toBe('1×5'); // 1 组 → 1
  });

  it('周六 RSA 和对抗被取消；技术不变', () => {
    const p = plan({ week: 3, dayId: 'E', color: 'YELLOW' });
    expect(find(p.slots, 'rsa').removed).toBe('yellow');
    expect(find(p.slots, 'ssg').removed).toBe('yellow');
    expect(activeSlots(p).map((s) => s.slotId)).toEqual(['pogo', 'rejump', 'sl_takeoff', 'skill']);
    expect(find(p.slots, 'skill').adjusted).toBe(false);
  });

  it('conditioning / skill / mobility 不变', () => {
    for (const s of plan({ week: 2, dayId: 'D', color: 'YELLOW' }).slots) {
      if (s.exercise.type !== 'strength') expect(s.prescription).toEqual(s.original.prescription);
    }
    expect(vol(find(plan({ week: 2, dayId: 'B', color: 'YELLOW' }).slots, 'bike'))).toBe('30 分钟');
  });

  it('比赛周同样适用', () => {
    const s = find(plan({ week: 6, dayId: 'T1', color: 'YELLOW' }).slots, 'accel_10');
    expect(vol(s)).toBe('2×10 m');
  });
});

// ---------------------------------------------------------------- RED
describe('RED', () => {
  it('只剩轻骑 / 休息两个选项', () => {
    const p = plan({ week: 2, dayId: 'C', color: 'RED' });
    expect(p.mode).toBe('redChoice');
    expect(p.slots).toEqual([]);
    expect(rules.adjustments.red.options.map((o) => o.label)).toEqual(['无痛轻骑 15–25 分钟', '休息']);
  });

  it('选轻骑：只有一项单车 15–25 分钟', () => {
    const p = plan({ week: 2, dayId: 'C', color: 'RED', redOptionId: 'light_bike' });
    expect(p.mode).toBe('normal');
    expect(p.slots.map((s) => [s.name, vol(s)])).toEqual([['无痛轻骑', '15–25 分钟']]);
  });

  it('选休息：当天记为休息', () => {
    const p = plan({ week: 2, dayId: 'C', color: 'RED', redOptionId: 'rest' });
    expect(p.mode).toBe('redRest');
    expect(rules.adjustments.red.options.find((o) => o.id === 'rest')!.sessionStatus).toBe('rested');
  });
});

// ---------------------------------------------------------------- 开关
describe('开关', () => {
  it('时间不够：accessory 全部移除，冲刺休息不变', () => {
    const before = plan({ week: 3, dayId: 'A', color: 'GREEN' });
    const after = plan({ week: 3, dayId: 'A', color: 'GREEN', toggles: { timeShort: true } });
    expect(activeSlots(after).map((s) => s.slotId)).toEqual(['pogo', 'cmj', 'broad_jump', 'accel_10', 'accel_20', 'squat']);
    for (const s of after.slots) if (s.priority === 'accessory') expect(s.removed).toBe('timeShort');
    for (const id of ['accel_10', 'accel_20']) {
      expect(find(after.slots, id).prescription.restSec).toEqual(find(before.slots, id).prescription.restSec);
    }
    expect(formatRest(find(after.slots, 'accel_20').prescription.restSec)).toBe('2–3 分钟');
  });

  it('没有六角杠：换杠铃硬拉，RPE 7，组数沿用当周', () => {
    const w1 = find(plan({ week: 1, dayId: 'C', color: 'GREEN', toggles: { noHexBar: true } }).slots, 'hex_dl');
    expect([w1.name, vol(w1), formatIntensity(w1.prescription.intensity)]).toEqual(['杠铃硬拉', '3×3', 'RPE 7']);
    expect(w1.original.name).toBe('六角杠硬拉');
    const w5 = find(plan({ week: 5, dayId: 'C', color: 'GREEN', toggles: { noHexBar: true } }).slots, 'hex_dl');
    expect(vol(w5)).toBe('2×3');
  });

  it('没有同伴：对抗改有球间歇（段数、段长、休息不变，强度 80–85%）；W4 信号反应 COD 改回预定变向', () => {
    const ssg = find(plan({ week: 5, dayId: 'E', color: 'GREEN', toggles: { noPartner: true } }).slots, 'ssg');
    expect([ssg.exerciseId, vol(ssg), formatIntensity(ssg.prescription.intensity), formatRest(ssg.prescription.restSec)]).toEqual([
      'solo_ball_intervals',
      '4×3 分钟',
      '80–85%',
      '2–3 分钟',
    ]);
    const cut = find(plan({ week: 4, dayId: 'C', color: 'GREEN', toggles: { noPartner: true } }).slots, 'reactive_cut');
    expect([cut.exerciseId, cut.name, vol(cut)]).toEqual(['planned_cut', '预定 45–90° 切入', '2×(5+5 m)']);
  });

  it('开关和 YELLOW 叠加', () => {
    const s = find(plan({ week: 1, dayId: 'C', color: 'YELLOW', toggles: { noHexBar: true } }).slots, 'hex_dl');
    expect([s.name, vol(s), formatIntensity(s.prescription.intensity)]).toEqual(['杠铃硬拉', '2×3', 'RPE 7']);
  });

  it('二选一：选了高位下拉就按高位下拉', () => {
    const s = find(plan({ week: 1, dayId: 'B', color: 'GREEN', slotChoices: { pull: { exerciseId: 'lat_pulldown' } } }).slots, 'pull');
    expect([s.exerciseId, s.name, s.adjusted]).toEqual(['lat_pulldown', '高位下拉', false]);
  });

  it('减重建议选「少一组」', () => {
    const s = find(plan({ week: 1, dayId: 'A', color: 'GREEN', slotChoices: { squat: { dropSet: true } } }).slots, 'squat');
    expect(vol(s)).toBe('2×3');
  });
});

// ---------------------------------------------------------------- 进阶
describe('力量自动进阶', () => {
  const squat = program.exercises.back_squat!;
  const legCurl = program.exercises.leg_curl!;
  const entry = (date: string, logs: SetLog[]): HistoryEntry => ({ sessionId: logs[0]!.sessionId, date, startedAt: 0, logs });
  const squatHistory = (reps: number[], lastRpe: number | null, o: { readiness?: SetLog['readiness']; weightKg?: number } = {}) => [
    entry('2026-09-21', strengthLogs({ sessionId: 'a', date: '2026-09-21', slotId: 'squat', exerciseId: 'back_squat', weightKg: o.weightKg ?? 100, reps, lastRpe, targetSets: 3, targetReps: [3, 3], readiness: o.readiness })),
  ];
  const suggest = (history: HistoryEntry[], o: { week?: number; currentSets?: number; prevWeekSets?: number | null; exercise?: typeof squat; inc?: number } = {}) =>
    suggestLoad({
      program,
      exercise: o.exercise ?? squat,
      week: o.week ?? 2,
      currentSets: o.currentSets ?? 3,
      prevWeekSets: o.prevWeekSets === undefined ? 3 : o.prevWeekSets,
      incrementKg: o.inc ?? 2.5,
      history,
    });

  it('加重：3×3 全部完成、末组 RPE 7、GREEN → +2.5 kg，并给出理由', () => {
    const s = suggest(squatHistory([3, 3, 3], 7));
    expect(s.kind).toBe('increase');
    expect(s.kind !== 'none' && s.kind !== 'bodyweight' && s.weightKg).toBe(102.5);
    expect(s.reason).toBe('上次 3×3 全部完成，末组 RPE 7 → +2.5 kg');
  });

  it('加重步长可按动作改；上肢默认 2.5、下肢默认 2.5', () => {
    expect(incrementFor(program, 'bench_press', {})).toBe(2.5);
    expect(incrementFor(program, 'back_squat', {})).toBe(2.5);
    expect(incrementFor(program, 'back_squat', { back_squat: 5 })).toBe(5);
    const s = suggest(squatHistory([3, 3, 3], 6), { inc: 5 });
    expect(s.kind === 'increase' && s.weightKg).toBe(105);
  });

  it.each([
    ['末组 RPE 8', [3, 3, 3], 8, {}, '上次末组 RPE 8'],
    ['未达标（少一组）', [3, 3], 7, {}, '上次只完成 2/3 组'],
    ['未达标（次数不够）', [3, 2, 3], 7, {}, '上次有组没达到 3 次'],
    ['那天 YELLOW', [3, 3, 3], 7, { readiness: 'YELLOW' as const }, '上次状态 YELLOW，不作为加重依据'],
  ])('保持：%s', (_name, reps, rpe, o, reason) => {
    const s = suggest(squatHistory(reps, rpe, o));
    expect(s.kind).toBe('hold');
    expect(s.kind === 'hold' && s.weightKg).toBe(100);
    expect(s.reason).toContain(reason);
  });

  it('保持：本周处方比上周多了组（W3 深蹲 3 → 4 组）', () => {
    const s = suggest(squatHistory([3, 3, 3], 7), { week: 3, currentSets: 4, prevWeekSets: 3 });
    expect(s.kind).toBe('hold');
    expect(s.reason).toContain('本周比上周多了组（3→4 组）');
  });

  it('保持：W5、W6 不加重', () => {
    expect(suggest(squatHistory([3, 3, 3], 7), { week: 5, currentSets: 2, prevWeekSets: 4 }).kind).toBe('hold');
    expect(suggest(squatHistory([3, 3, 3], 7), { week: 6, currentSets: 2, prevWeekSets: null }).kind).toBe('hold');
  });

  it('减重：末组 RPE ≥ 9 → 减 7.5% 按步长取整，可选少一组', () => {
    const s = suggest(squatHistory([3, 3, 3], 9));
    expect(s.kind).toBe('decrease');
    expect(s.kind === 'decrease' && [s.weightKg, s.dropSetOption]).toEqual([92.5, true]);
    const s2 = suggest(squatHistory([3, 3, 3], 10, { weightKg: 60 }));
    expect(s2.kind === 'decrease' && s2.weightKg).toBe(55);
  });

  it('次数范围：全部到上限才加重，到下限保持，低于下限未达标', () => {
    const curl = (reps: number[]) => [
      entry('2026-09-23', strengthLogs({ sessionId: 'c', date: '2026-09-23', slotId: 'leg_curl', exerciseId: 'leg_curl', weightKg: 40, reps, lastRpe: 7, targetReps: [6, 8] })),
    ];
    const opts = { exercise: legCurl, currentSets: 2, prevWeekSets: 2 };
    expect(suggest(curl([8, 8]), opts).kind).toBe('increase');
    const mid = suggest(curl([8, 7]), opts);
    expect([mid.kind, mid.reason.includes('上限 8 次')]).toEqual(['hold', true]);
    const low = suggest(curl([8, 5]), opts);
    expect([low.kind, low.reason.includes('没达到 6 次')]).toEqual(['hold', true]);
  });

  it('分侧动作两侧都要达标', () => {
    const bss = program.exercises.bulgarian_split_squat!;
    const logs = strengthLogs({ sessionId: 'b', date: '2026-09-23', slotId: 'bss', exerciseId: 'bulgarian_split_squat', weightKg: 20, reps: [5, 5], lastRpe: 7, targetReps: [5, 5], sides: ['L', 'R'] });
    expect(suggest([entry('2026-09-23', logs)], { exercise: bss, currentSets: 2, prevWeekSets: 2 }).kind).toBe('increase');
    const missingRight = logs.filter((l) => !(l.setIndex === 1 && l.side === 'R'));
    expect(suggest([entry('2026-09-23', missingRight)], { exercise: bss, currentSets: 2, prevWeekSets: 2 }).reason).toContain('1/2 组');
  });

  it('用最近一次有记录的训练', () => {
    const old = squatHistory([3, 3, 3], 7)[0]!;
    const recent = entry('2026-09-28', strengthLogs({ sessionId: 'n', date: '2026-09-28', slotId: 'squat', exerciseId: 'back_squat', weightKg: 102.5, reps: [3, 3, 3], lastRpe: 8, targetReps: [3, 3] }));
    const s = suggest([recent, old], { week: 3, currentSets: 4, prevWeekSets: 3 });
    expect(s.kind === 'hold' && s.weightKg).toBe(102.5);
  });

  it('自重动作只显示上次表现；从未做过不给建议', () => {
    const pull = program.exercises.pull_up!;
    const logs = strengthLogs({ sessionId: 'p', date: '2026-09-22', slotId: 'pull', exerciseId: 'pull_up', weightKg: 0, reps: [6, 6, 5], lastRpe: 8, targetReps: [5, 6] });
    const s = suggest([entry('2026-09-22', logs)], { exercise: pull });
    expect([s.kind, s.reason]).toEqual(['bodyweight', '自重动作，上次 3×6/6/5']);
    expect(suggest([]).kind).toBe('none');
  });

  it('修改历史记录后建议重新计算', () => {
    const history = squatHistory([3, 3, 3], 7);
    expect(suggest(history).kind).toBe('increase');
    const edited = history.map((h) => ({ ...h, logs: h.logs.map((l) => (l.rpe !== null ? { ...l, rpe: 9 } : l)) }));
    expect(suggest(edited).kind).toBe('decrease');
    const deleted = history.map((h) => ({ ...h, logs: h.logs.filter((l) => l.setIndex !== 2) }));
    expect(suggest(deleted).kind).toBe('hold');
    expect(suggest([]).kind).toBe('none');
  });
});

// ---------------------------------------------------------------- 跳跃预算
describe('跳跃预算', () => {
  const ex = program.exercises;

  it('完成若干 plyo 后累计数正确', () => {
    const logs = [
      makeLog({ slotId: 'pogo', exerciseId: 'pogo', setIndex: 0, reps: 8 }),
      makeLog({ slotId: 'pogo', exerciseId: 'pogo', setIndex: 1, reps: 8 }),
      makeLog({ slotId: 'cmj', exerciseId: 'cmj', setIndex: 0, reps: 2 }),
      makeLog({ slotId: 'rejump', exerciseId: 'jump_land_rejump', setIndex: 0, reps: 2 }), // 2 对 = 4 跳
      makeLog({ slotId: 'squat', exerciseId: 'back_squat', setIndex: 0, reps: 3, weightKg: 100 }), // 不计
      makeLog({ slotId: 'pogo', exerciseId: 'pogo', setIndex: 2, reps: 8, completed: false }), // 未完成不计
    ];
    expect(totalJumpContacts(logs, ex)).toBe(16 + 2 + 4);
  });

  it('分侧动作两侧都计入', () => {
    const logs = [
      makeLog({ slotId: 'lateral_jump', exerciseId: 'lateral_jump_stick', setIndex: 0, side: 'L', reps: 2 }),
      makeLog({ slotId: 'lateral_jump', exerciseId: 'lateral_jump_stick', setIndex: 0, side: 'R', reps: 2 }),
    ];
    expect(totalJumpContacts(logs, ex)).toBe(4);
  });

  it('按计划完成一整周正好等于预算', () => {
    for (const week of [1, 2, 3, 4, 5]) {
      const logs: SetLog[] = [];
      for (const dayId of ['A', 'C', 'E']) {
        for (const s of activeSlots(plan({ week, dayId, color: 'GREEN' }))) {
          for (const u of slotUnits(s)) logs.push(makeLog({ slotId: s.slotId, exerciseId: s.exerciseId, setIndex: u.setIndex, side: u.side, reps: s.prescription.reps?.max ?? null }));
        }
      }
      expect(totalJumpContacts(logs, ex)).toBe(rules.jumpBudget.byWeek[String(week)]);
    }
  });
});

// ---------------------------------------------------------------- 篮球联动
describe('篮球联动', () => {
  it('周五激烈全场 → 周六 RSA 和对抗取消，并说明原因', () => {
    const logs = [makeBasketball({ date: '2026-10-16', intenseFullCourt: true })];
    const fc = fullCourtDayBefore(program, '2026-10-17', logs);
    expect(fc).toBeDefined();
    const p = plan({ week: 4, dayId: 'E', color: 'GREEN', fullCourtYesterday: !!fc });
    expect(find(p.slots, 'rsa').removed).toBe('fullCourt');
    expect(find(p.slots, 'ssg').removed).toBe('fullCourt');
    expect(p.banners).toContain('周五已打激烈全场：今天取消 RSA 与对抗，改为恢复。');
    expect(activeSlots(p).map((s) => s.slotId)).toEqual(['pogo', 'rejump', 'sl_takeoff', 'skill', 'recovery_bike', 'recovery_mobility']);
  });

  it('不是周五的全场、或不激烈，不影响周六', () => {
    expect(fullCourtDayBefore(program, '2026-10-17', [makeBasketball({ date: '2026-10-16', intenseFullCourt: false })])).toBeUndefined();
    expect(fullCourtDayBefore(program, '2026-10-17', [makeBasketball({ date: '2026-10-15', intenseFullCourt: true })])).toBeUndefined();
    expect(fullCourtDayBefore(program, '2026-10-18', [makeBasketball({ date: '2026-10-17', intenseFullCourt: true })])).toBeUndefined();
  });

  it('训练日的高强度队训或比赛 → 替换本日', () => {
    const rule = rules.basketball.replaceTrainingDay;
    expect(triggersReplaceDay(rule, { type: 'team_practice', rpe: 7, intenseFullCourt: false })).toBe(true);
    expect(triggersReplaceDay(rule, { type: 'game', rpe: 5, intenseFullCourt: true })).toBe(true);
    expect(triggersReplaceDay(rule, { type: 'team_practice', rpe: 6, intenseFullCourt: false })).toBe(false);
    expect(triggersReplaceDay(rule, { type: 'pickup', rpe: 9, intenseFullCourt: true })).toBe(false);
  });

  it('前 24 小时内有 RPE ≥ 7 的篮球 → 提示删独立跳跃', () => {
    const rule = rules.basketball.plyoWarning;
    const now = Date.UTC(2026, 9, 14, 10);
    expect(plyoWarningLog(rule, [makeBasketball({ date: '2026-10-13', rpe: 7, endedAt: now - 20 * 3_600_000 })], now)).toBeDefined();
    expect(plyoWarningLog(rule, [makeBasketball({ date: '2026-10-12', rpe: 9, endedAt: now - 30 * 3_600_000 })], now)).toBeUndefined();
    expect(plyoWarningLog(rule, [makeBasketball({ date: '2026-10-13', rpe: 6, endedAt: now - 2 * 3_600_000 })], now)).toBeUndefined();
  });

  it('篮球计入每周负荷（分钟 × RPE）', () => {
    const sessions = [makeSession({ date: '2026-09-21', week: 1, dayId: 'A', durationMin: 85, sessionRpe: 7 })];
    const bb = [makeBasketball({ date: '2026-09-24', durationMin: 60, rpe: 8 })];
    expect(weeklyLoads(program, sessions, bb)[0]).toMatchObject({ week: 1, training: 595, basketball: 480 });
  });
});

// ---------------------------------------------------------------- 冲刺停止
describe('冲刺停止提醒', () => {
  it('连续两次比本节最快慢 3% 以上', () => {
    const cfg = rules.sprintStop;
    expect(shouldStopSprint([1.8, 1.82, 1.86, 1.87], cfg)).toBe(true);
    expect(shouldStopSprint([1.8, 1.86, 1.81, 1.87], cfg)).toBe(false);
    expect(shouldStopSprint([1.86, 1.87], cfg)).toBe(false);
    expect(shouldStopSprint([1.8, 1.85, 1.85], cfg)).toBe(false); // 正好 2.8%
  });
});

// ---------------------------------------------------------------- 挪训练日
describe('挪训练日', () => {
  const week4Sessions = [makeSession({ date: '2026-10-12', week: 4, dayId: 'A' }), makeSession({ date: '2026-10-14', week: 4, dayId: 'C', status: 'partial' })];

  it('周四改练周五的 D：周四变 D，周五「已挪走」', () => {
    const moves = [makeMove({ fromDate: '2026-10-16', toDate: '2026-10-15', dayId: 'D', week: 4 })];
    expect(effectiveDay(program, '2026-10-15', moves)!.dayId).toBe('D');
    const fri = effectiveDay(program, '2026-10-16', moves)!;
    expect(fri.dayId).toBeNull();
    expect(dayStatus(program, fri, undefined, '2026-10-15')).toBe('moved_away');
  });

  it('已经完成的训练日不可选', () => {
    const c = moveCandidates(program, '2026-10-15', [], week4Sessions);
    expect(c.map((x) => [x.dayId, x.disabledReason])).toEqual([
      ['A', '已完成'],
      ['B', null],
      ['C', '已完成'],
      ['D', null],
      ['E', null],
    ]);
  });

  it('会造成连续两天高负荷时提示（但允许）', () => {
    const c = moveCandidates(program, '2026-10-15', [], []);
    expect(c.find((x) => x.dayId === 'C')!.consecutiveHigh).toBe(false); // 周三挪走后周三变空
    expect(c.find((x) => x.dayId === 'E')!.consecutiveHigh).toBe(true); // 周三 C 也是高负荷
    expect(c.find((x) => x.dayId === 'D')!.consecutiveHigh).toBe(false);
    const tue = moveCandidates(program, '2026-10-13', [], []);
    expect(tue.find((x) => x.dayId === 'E')!.consecutiveHigh).toBe(true); // 周一 A、周三 C 都是高负荷
    expect(tue.find((x) => x.dayId === 'D')!.consecutiveHigh).toBe(false);
  });

  it('日历状态不显示失败字样：过去没练的训练日是「未记录」', () => {
    const eff = effectiveDay(program, '2026-10-13', [])!;
    expect(dayStatus(program, eff, undefined, '2026-10-15')).toBe('unrecorded');
    expect(dayStatus(program, effectiveDay(program, '2026-10-15', [])!, undefined, '2026-10-15')).toBe('rest');
    const planned = makeSession({ date: '2026-10-13', week: 4, dayId: 'B', status: 'planned' });
    expect(primarySession([planned], '2026-10-13')).toBe(planned);
    expect(dayStatus(program, eff, planned, '2026-10-15')).toBe('unrecorded');
  });
});

// ---------------------------------------------------------------- 中途改颜色
describe('训练中途改颜色', () => {
  const plans = (week: number, dayId: string) => ({
    GREEN: plan({ week, dayId, color: 'GREEN' }),
    YELLOW: plan({ week, dayId, color: 'YELLOW' }),
    RED: plan({ week, dayId, color: 'RED' }),
  });

  it('GREEN → YELLOW：已完成的不变，未完成的被改写', () => {
    const p = plans(4, 'C');
    // GREEN 下做完了侧向跳 2×2/侧，单腿前跳做了一半
    const logs: SetLog[] = [
      ...[0, 1].flatMap((i) => (['L', 'R'] as const).map((side) => makeLog({ slotId: 'lateral_jump', exerciseId: 'lateral_jump_stick', setIndex: i, side, reps: 2 }))),
      makeLog({ slotId: 'sl_hop', exerciseId: 'single_leg_hop_stick', setIndex: 0, side: 'L', reps: 2 }),
    ];
    const { slots } = resolveDisplaySlots(p, 'YELLOW', logs, {});
    const lat = slots.find((s) => s.slot.slotId === 'lateral_jump')!;
    expect([lat.progress, vol(lat.slot), lat.slot.adjusted]).toEqual(['done', '2×2/侧', false]);
    const stop = slots.find((s) => s.slot.slotId === 'run_in_stop')!;
    expect([stop.progress, vol(stop.slot), formatVolume(stop.slot.original.prescription, stop.slot.exercise)]).toEqual(['todo', '2×10 m', '4×10 m']);
    const hop = slots.find((s) => s.slot.slotId === 'sl_hop')!;
    expect([hop.progress, vol(hop.slot)]).toEqual(['partial', '1×1/侧']);
  });

  it('改成 RED：已做的保留，其余换成 RED 选项', () => {
    const p = plans(4, 'C');
    const logs = [makeLog({ slotId: 'lateral_jump', exerciseId: 'lateral_jump_stick', setIndex: 0, side: 'L', reps: 2 })];
    const { slots, plan: current } = resolveDisplaySlots(p, 'RED', logs, {});
    expect(current.mode).toBe('redChoice');
    expect(slots.map((s) => [s.slot.slotId, s.progress])).toEqual([['lateral_jump', 'done']]);
  });

  it('结束时：全部有结果记完成，否则部分完成', () => {
    const p = plans(1, 'D');
    const logs = activeSlots(p.GREEN).flatMap((s) => slotUnits(s).map((u) => makeLog({ slotId: s.slotId, exerciseId: s.exerciseId, setIndex: u.setIndex, side: u.side })));
    expect(finishStatus(resolveDisplaySlots(p, 'GREEN', logs, {}).slots)).toBe('completed');
    const partialLogs = logs.filter((l) => l.slotId !== 'mobility');
    expect(finishStatus(resolveDisplaySlots(p, 'GREEN', partialLogs, {}).slots)).toBe('partial');
    const skipped = { mobility: { state: 'skipped' as const, reason: null, at: 0 } };
    expect(finishStatus(resolveDisplaySlots(p, 'GREEN', partialLogs, skipped).slots)).toBe('completed');
  });

  it('今天页训练圆环：完成单元 / 总单元；跳过的整项算有结果', () => {
    const p = plans(1, 'D').GREEN;
    const all = activeSlots(p).flatMap((s) => slotUnits(s).map((u) => makeLog({ slotId: s.slotId, exerciseId: s.exerciseId, setIndex: u.setIndex, side: u.side })));
    const total = all.length;
    expect(planCompletion(p, [], {})).toEqual({ done: 0, total });
    expect(planCompletion(p, all.slice(0, 3), {})).toEqual({ done: 3, total });
    const first = activeSlots(p)[0]!;
    const skipped = { [first.slotId]: { state: 'skipped' as const, reason: null, at: 0 } };
    expect(planCompletion(p, [], skipped)).toEqual({ done: slotUnits(first).length, total });
    expect(planCompletion(p, all, {})).toEqual({ done: total, total });
  });

  it('RSA 按每一次记录：每次之间休 25 秒，组间休 3 分钟', () => {
    const rsa = find(plan({ week: 4, dayId: 'E', color: 'GREEN' }).slots, 'rsa');
    const units = slotUnits(rsa);
    expect(units).toHaveLength(10);
    expect(units.map((u) => u.restAfterSec).slice(0, 5)).toEqual([25, 25, 25, 25, 180]);
  });

  it('单侧力量两侧完成后再休息', () => {
    const bss = find(plan({ week: 1, dayId: 'C', color: 'GREEN' }).slots, 'bss');
    expect(slotUnits(bss).map((u) => [u.label, u.restAfterSec])).toEqual([
      ['第 1 组 · 左', null],
      ['第 1 组 · 右', 90],
      ['第 2 组 · 左', null],
      ['第 2 组 · 右', 90],
    ]);
  });
});
