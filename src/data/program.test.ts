/**
 * 阶段一验收：program.json 覆盖 plan.pdf 全部 6 页。
 * 每个 describe 对应 PDF 的一页 / 一张表，期望值直接抄 PDF。
 */
import { describe, expect, it } from 'vitest';
import programJson from './program.json';
import { program } from './program';
import { parseProgram, ProgramValidationError } from '../schema/validateProgram';
import { dayIdFor, plannedWeeklyJumps, resolveAllSlots, resolveDay } from '../domain/program';
import { formatIntensity, formatRest, formatVolume } from '../domain/format';
import { addDays, WEEKDAYS } from '../lib/date';

/** 某周某天某槽位的处方简写；当周不做返回 '—' */
function vol(week: number, dayId: string, slotId: string): string {
  const s = resolveAllSlots(program, week, dayId).find((x) => x.slotId === slotId);
  if (!s) throw new Error(`没有槽位 ${dayId}.${slotId}`);
  return s.enabled ? formatVolume(s.prescription, s.exercise) : '—';
}
function slot(week: number, dayId: string, slotId: string) {
  const s = resolveDay(program, week, dayId).find((x) => x.slotId === slotId);
  if (!s) throw new Error(`W${week} ${dayId} 没有启用的槽位 ${slotId}`);
  return s;
}
const intensity = (w: number, d: string, id: string) => formatIntensity(slot(w, d, id).prescription.intensity);
const rest = (w: number, d: string, id: string) => formatRest(slot(w, d, id).prescription.restSec);
const byWeek = (dayId: string, slotId: string, weeks = [1, 2, 3, 4, 5]) => weeks.map((w) => vol(w, dayId, slotId));
const slotIds = (week: number, dayId: string) => resolveDay(program, week, dayId).map((s) => s.slotId);

describe('结构校验', () => {
  it('program.json 通过 schema 和跨字段检查', () => {
    expect(() => parseProgram(programJson)).not.toThrow();
  });

  it('引用错误会被拒绝（导入别的计划时同样拦截）', () => {
    const broken = structuredClone(programJson) as any;
    broken.weekOverrides.push({ weeks: [9], dayId: 'A', slotId: 'nope' });
    broken.days.A.slots[0].exerciseId = 'missing_exercise';
    broken.weeks[1].startDate = '2026-09-29';
    try {
      parseProgram(broken);
      expect.unreachable();
    } catch (e) {
      const issues = (e as ProgramValidationError).issues.join('\n');
      expect(issues).toContain('槽位不存在');
      expect(issues).toContain('W9 不存在');
      expect(issues).toContain('missing_exercise');
      expect(issues).toContain('W2: startDate 应为 2026-09-28');
    }
  });

  it('动作需要的器械 / 同伴缺失时必须有替换规则', () => {
    const broken = structuredClone(programJson) as any;
    broken.rules.substitutions = broken.rules.substitutions.filter((s: any) => s.exerciseId !== 'hex_bar_deadlift');
    expect(() => parseProgram(broken)).toThrow(/noHexBar: 动作 hex_bar_deadlift 受影响但没有替换规则/);
  });
});

describe('计划层', () => {
  it('名称与日期', () => {
    expect(program.name).toBe('篮球专项训练');
    expect(program.startDate).toBe('2026-09-21');
    expect(program.endDate).toBe('2026-11-01');
    expect(program.gameDate).toBe('2026-11-01');
    expect(program.weeks.map((w) => w.startDate)).toEqual(['2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26']);
  });

  it('W1–W5 常规周：一 A / 二 B / 三 C / 四休息 / 五 D / 六 E / 日休息', () => {
    for (const w of [1, 2, 3, 4, 5]) {
      expect(WEEKDAYS.map((wd) => dayIdFor(program, w, wd))).toEqual(['A', 'B', 'C', 'REST', 'D', 'E', 'REST']);
    }
  });

  it('W6 比赛周：一、二训练，三休息，四、五训练，六休息，日比赛（p6）', () => {
    expect(WEEKDAYS.map((wd) => dayIdFor(program, 6, wd))).toEqual(['T1', 'T2', 'REST', 'T4', 'T5', 'REST', 'GAME']);
    expect(addDays(program.weeks[5]!.startDate, 6)).toBe(program.gameDate);
  });

  it('负荷类型：A/C/E high，B/D low，比赛周训练日 taper，休息 rest，比赛 game', () => {
    const load = (id: string) => program.days[id]!.loadType;
    expect(['A', 'C', 'E'].map(load)).toEqual(['high', 'high', 'high']);
    expect(['B', 'D'].map(load)).toEqual(['low', 'low']);
    expect(['T1', 'T2', 'T4', 'T5'].map(load)).toEqual(['taper', 'taper', 'taper', 'taper']);
    expect(load('REST')).toBe('rest');
    expect(load('GAME')).toBe('game');
  });

  it('预计时长（p1–p4、p6）', () => {
    const dur = (id: string) => program.days[id]!.durationMin;
    expect(dur('A')).toEqual({ min: 80, max: 90 });
    expect(dur('B')).toEqual({ min: 65, max: 80 });
    expect(dur('C')).toEqual({ min: 80, max: 90 });
    expect(dur('D')).toEqual({ min: 55, max: 70 });
    expect(dur('E')).toEqual({ min: 65, max: 85 });
    expect(dur('T1')).toEqual({ min: 45, max: 55 });
    expect(dur('T2')).toEqual({ min: 30, max: 40 });
    expect(dur('T4')).toEqual({ min: 25, max: 35 });
    expect(dur('T5')).toEqual({ min: 20, max: 25 });
  });
});

describe('p1 周一 A（W1 基础版）', () => {
  it('动作顺序与处方', () => {
    expect(slotIds(1, 'A')).toEqual(['pogo', 'cmj', 'broad_jump', 'split_start', 'accel_10', 'squat', 'rdl', 'calf_raise', 'row', 'dead_bug']);
    const table = slotIds(1, 'A').map((id) => [vol(1, 'A', id), intensity(1, 'A', id), rest(1, 'A', id)]);
    expect(table).toEqual([
      ['2×8', '轻快', '45–60 秒'],
      ['3×2', '高意图', '75–90 秒'],
      ['2×2', '85–90%', '90 秒'],
      ['4×5 m', '90–95%', '60–75 秒'],
      ['4×10 m', '90–95%', '90–120 秒'],
      ['3×3', 'RPE 7–8', '3 分钟'],
      ['2×5', 'RPE 7', '2 分钟'],
      ['2×8', 'RPE 7', '60–90 秒'],
      ['2×6', 'RPE 7–8', '90 秒'],
      ['2×6/侧', '控制呼气', '45 秒'],
    ]);
    expect(formatRest(slot(1, 'A', 'cmj').prescription.repRestSec)).toBe('15–20 秒');
  });

  it('热身 12–15 分钟、5 步', () => {
    expect(program.days.A!.warmup!.durationMin).toEqual({ min: 12, max: 15 });
    expect(program.days.A!.warmup!.steps).toHaveLength(5);
  });
});

describe('p5-01 周一进阶：弹跳 / 加速 / 深蹲', () => {
  it('Pogo / CMJ / 跳远', () => {
    expect(byWeek('A', 'pogo')).toEqual(['2×8', '2×8', '2×6', '2×6', '2×4']);
    expect(byWeek('A', 'cmj')).toEqual(['3×2', '4×2', '4×2', '4×2', '3×2']);
    expect(byWeek('A', 'broad_jump')).toEqual(['2×2', '3×2', '3×2', '3×2', '2×2']);
  });

  it('加速距离与次数：W1 4×5+4×10，W2 4×5+5×10，W3 4×10+3×20，W4 3×10+4×20，W5 4×10+2×20', () => {
    expect(byWeek('A', 'split_start')).toEqual(['4×5 m', '4×5 m', '—', '—', '—']);
    expect(byWeek('A', 'accel_10')).toEqual(['4×10 m', '5×10 m', '4×10 m', '3×10 m', '4×10 m']);
    expect(byWeek('A', 'accel_20')).toEqual(['—', '—', '3×20 m', '4×20 m', '2×20 m']);
  });

  it('W3–5 加速 95–100% 意图；10 m 休 90–120 秒，20 m 休 2–3 分钟', () => {
    for (const w of [3, 4, 5]) {
      expect(intensity(w, 'A', 'accel_10')).toBe('95–100% 意图');
      expect(intensity(w, 'A', 'accel_20')).toBe('95–100% 意图');
      expect(rest(w, 'A', 'accel_10')).toBe('90–120 秒');
      expect(rest(w, 'A', 'accel_20')).toBe('2–3 分钟');
    }
  });

  it('深蹲：W1–2 3×3；W3–4 4×3；W5 2×3', () => {
    expect(byWeek('A', 'squat')).toEqual(['3×3', '3×3', '4×3', '4×3', '2×3']);
  });
});

describe('p2 周三 C（W1 基础版）', () => {
  it('动作顺序与处方', () => {
    expect(slotIds(1, 'C')).toEqual(['lateral_jump', 'sl_hop', 'run_in_stop', 'planned_cut', 'closeout', 'hex_dl', 'bss', 'leg_curl', 'db_bench', 'carry']);
    const table = slotIds(1, 'C').map((id) => [vol(1, 'C', id), intensity(1, 'C', id), rest(1, 'C', id)]);
    expect(table).toEqual([
      ['2×2/侧', '稳住 2 秒', '60–90 秒'],
      ['1×2/侧', '低幅', '45 秒'],
      ['4×5 m', '70%', '60–90 秒'],
      ['4×(5+3 m)', '70–80%', '75–90 秒'],
      ['2×(3+3 m)', '70–80%', '75–90 秒'],
      ['3×3', 'RPE 7–8', '3 分钟'],
      ['2×5/侧', 'RPE 7', '90–120 秒'],
      ['2×6–8', 'RPE 7', '90 秒'],
      ['2×6', 'RPE 7', '90 秒'],
      ['2×20 m/侧', '躯干稳定', '60 秒'],
    ]);
    expect(slot(1, 'C', 'planned_cut').name).toBe('预定 45° 切入');
  });
});

describe('p5-02 周三进阶：急停 / COD / 防守组合', () => {
  it('跑入急停', () => {
    expect(byWeek('C', 'run_in_stop')).toEqual(['4×5 m', '4×8 m', '4×10 m', '4×10 m', '2×10 m']);
    expect([1, 2, 3, 4, 5].map((w) => intensity(w, 'C', 'run_in_stop'))).toEqual(['70%', '75–80%', '80–85%', '80–85%', '85–90%']);
  });

  it('COD：W2 4×(5+3) 45°，W3 4×(5+5) 45–90°，W4 同 W3 但 2 次改左右信号反应，W5 4×(5+5) 85–90%', () => {
    expect(byWeek('C', 'planned_cut')).toEqual(['4×(5+3 m)', '4×(5+3 m)', '4×(5+5 m)', '2×(5+5 m)', '4×(5+5 m)']);
    expect(byWeek('C', 'reactive_cut')).toEqual(['—', '—', '—', '2×(5+5 m)', '—']);
    expect(slot(2, 'C', 'planned_cut').name).toBe('预定 45° 切入');
    expect(slot(3, 'C', 'planned_cut').name).toBe('预定 45–90° 切入');
    expect(intensity(5, 'C', 'planned_cut')).toBe('85–90%');
    expect(slot(4, 'C', 'reactive_cut').exercise.requiresPartner).toBe(true);
  });

  it('防守组合 = 3 m closeout + 2 m 后撤 + 3 m 横移：W2 2×，W3–4 4×，W5 2×', () => {
    expect(byWeek('C', 'closeout')).toEqual(['2×(3+3 m)', '2×(3+2+3 m)', '4×(3+2+3 m)', '4×(3+2+3 m)', '2×(3+2+3 m)']);
  });

  it('休息：W2 组合休 90 秒；W3–5 急停、COD、组合各次休 90–120 秒', () => {
    expect(rest(2, 'C', 'closeout')).toBe('90 秒');
    for (const w of [3, 4, 5]) {
      for (const id of ['run_in_stop', 'planned_cut', 'closeout']) expect(rest(w, 'C', id)).toBe('90–120 秒');
    }
    expect(rest(4, 'C', 'reactive_cut')).toBe('90–120 秒');
  });
});

describe('p3 周二 B / 周五 D', () => {
  it('B：上肢 + Zone 2', () => {
    expect(slotIds(1, 'B')).toEqual(['bench', 'pull', 'db_ohp', 'pallof', 'bike']);
    const table = slotIds(1, 'B').map((id) => [vol(1, 'B', id), intensity(1, 'B', id), rest(1, 'B', id)]);
    expect(table).toEqual([
      ['3×3', 'RPE 7–8', '2.5–3 分钟'],
      ['3×5–6', 'RPE 7–8', '2 分钟'],
      ['2×6', 'RPE 7', '90 秒'],
      ['2×8/侧', '稳定', '45–60 秒'],
      ['25 分钟', 'RPE 3–4，能完整说话', ''],
    ]);
    expect(slot(1, 'B', 'pull').name).toBe('引体向上 / 高位下拉');
    expect(slot(1, 'B', 'pull').alternatives).toEqual(['lat_pulldown']);
    expect(slot(1, 'B', 'pallof').prescription.note).toBe('停 2 秒');
  });

  it('D：技术 + 恢复', () => {
    expect(slotIds(1, 'D')).toEqual(['handling_shooting', 'footwork_ft', 'bike', 'side_plank', 'mobility']);
    const table = slotIds(1, 'D').map((id) => [vol(1, 'D', id), intensity(1, 'D', id), rest(1, 'D', id)]);
    expect(table).toEqual([
      ['控球 8 分钟 → 投篮 10 分钟', '低速控球，定点或低幅跳投', ''],
      ['脚步与终结 6 分钟 → 罚球 6 分钟', '50–60%，每次重置', ''],
      ['15 分钟', 'RPE 3', ''],
      ['2×20–30 秒/侧', '', '30–45 秒'],
      ['5 分钟', '舒适幅度', ''],
    ]);
  });

  it('p5-03：周二单车 W1–5 为 25 / 30 / 25 / 25 / 20 分钟；周五均 15 分钟', () => {
    expect(byWeek('B', 'bike')).toEqual(['25 分钟', '30 分钟', '25 分钟', '25 分钟', '20 分钟']);
    expect(byWeek('D', 'bike')).toEqual(['15 分钟', '15 分钟', '15 分钟', '15 分钟', '15 分钟']);
  });
});

describe('p4 周六 E', () => {
  it('起跳与技术 W1–2 / W3–5', () => {
    expect(byWeek('E', 'pogo')).toEqual(['2×6', '2×6', '2×4', '2×4', '2×4']);
    expect(byWeek('E', 'rejump')).toEqual(['2×2 对', '2×2 对', '2×2 对', '2×2 对', '2×2 对']);
    expect(byWeek('E', 'sl_takeoff')).toEqual(['—', '—', '2×1/侧', '2×1/侧', '2×1/侧']);
    expect(byWeek('E', 'skill')).toEqual(['15 分钟', '15 分钟', '15 分钟', '15 分钟', '15 分钟']);
    expect(intensity(1, 'E', 'skill')).toBe('RPE 4–5');
  });

  it('二次起跳每对 = 2 次跳，2×2 对 = 8 次跳', () => {
    const s = slot(1, 'E', 'rejump');
    expect(s.exercise.jumpContacts * s.prescription.sets * s.prescription.reps!.max).toBe(8);
  });

  it('单脚起跳 2×1/侧 = 4 次跳', () => {
    const s = slot(3, 'E', 'sl_takeoff');
    expect(s.exercise.jumpContacts * s.prescription.sets * s.prescription.reps!.max * 2).toBe(4);
  });

  it('当周体能剂量：RSA 与对抗', () => {
    expect(byWeek('E', 'rsa')).toEqual(['—', '—', '2 组×4 次×15 m', '2 组×5 次×15 m', '—']);
    expect(byWeek('E', 'ssg')).toEqual(['4×2 分钟', '5×2 分钟', '3×2 分钟', '3×2 分钟', '4×3 分钟']);
    expect(intensity(1, 'E', 'ssg')).toBe('RPE 7–8');
    expect([1, 2, 3, 4, 5].map((w) => rest(w, 'E', 'ssg'))).toEqual(['2 分钟', '2 分钟', '2 分钟', '2 分钟', '2–3 分钟']);
    expect(formatRest(slot(3, 'E', 'rsa').prescription.repRestSec)).toBe('25–30 秒');
    expect(rest(3, 'E', 'rsa')).toBe('3 分钟');
  });

  it('顺序：技术后、对抗前做 RSA', () => {
    expect(slotIds(3, 'E')).toEqual(['pogo', 'rejump', 'sl_takeoff', 'skill', 'rsa', 'ssg']);
  });

  it('冷身：轻投篮 10–15 分钟、走路 5 分钟', () => {
    expect(program.days.E!.cooldown).toEqual(['轻投篮 10-15 分钟', '走路 5 分钟']);
  });
});

describe('p5-03 W5 减量', () => {
  it('六角杠硬拉 2×3；RDL、提踵、分腿蹲、腿弯举各留 1 组，次数不变', () => {
    expect(vol(5, 'C', 'hex_dl')).toBe('2×3');
    expect(vol(5, 'A', 'rdl')).toBe('1×5');
    expect(vol(5, 'A', 'calf_raise')).toBe('1×8');
    expect(vol(5, 'C', 'bss')).toBe('1×5/侧');
    expect(vol(5, 'C', 'leg_curl')).toBe('1×6–8');
  });

  it('周三两种跳跃各 1×2/侧', () => {
    expect(vol(5, 'C', 'lateral_jump')).toBe('1×2/侧');
    expect(vol(5, 'C', 'sl_hop')).toBe('1×2/侧');
  });

  it('上肢保留', () => {
    const upper = (w: number) => [vol(w, 'A', 'row'), vol(w, 'B', 'bench'), vol(w, 'B', 'pull'), vol(w, 'B', 'db_ohp'), vol(w, 'C', 'db_bench')];
    expect(upper(5)).toEqual(upper(1));
  });
});

describe('p6 比赛周', () => {
  const table = (dayId: string) => resolveDay(program, 6, dayId).map((s) => [s.name, formatVolume(s.prescription, s.exercise), formatIntensity(s.prescription.intensity), formatRest(s.prescription.restSec)]);

  it('周一 赛前 6 天', () => {
    expect(program.days.T1!.warmup!.durationMin).toEqual({ min: 12, max: 12 });
    expect(table('T1')).toEqual([
      ['双脚 Pogo 低幅弹跳', '1×8', '', '45–60 秒'],
      ['CMJ 反向纵跳', '2×2', '', '90 秒'],
      ['10 m 加速', '3×10 m', '约 95%', '2 分钟'],
      ['深蹲', '2×2', 'RPE 6–7', '2–3 分钟'],
      ['卧推', '2×3', 'RPE 6–7', '2–3 分钟'],
      ['划船', '2×5', 'RPE 6–7', '2–3 分钟'],
      ['死虫式', '1×6/侧', '', '45 秒'],
    ]);
  });

  it('周二 赛前 5 天', () => {
    expect(program.days.T2!.warmup!.durationMin).toEqual({ min: 8, max: 8 });
    expect(table('T2')).toEqual([
      ['哑铃卧推', '1×5', 'RPE 6', '90 秒'],
      ['下拉', '1×5', 'RPE 6', '90 秒'],
      ['Pallof 抗旋转推', '1×8/侧', '', '45–60 秒'],
      ['轻单车', '15 分钟', '轻', ''],
      ['活动度', '5 分钟', '', ''],
    ]);
  });

  it('周四 赛前 72 小时：不对抗，不练体能', () => {
    expect(table('T4')).toEqual([
      ['轻控球、传球、定点投篮', '15–20 分钟', '', ''],
      ['慢速战术走位', '5 分钟', '慢速', ''],
    ]);
    expect(program.days.T4!.notes).toContain('不对抗，不练体能。');
  });

  it('周五 赛前 48 小时', () => {
    expect(program.days.T5!.warmup).toEqual({ durationMin: { min: 10, max: 10 }, steps: ['含 2 次渐进跑'] });
    expect(table('T5')).toEqual([
      ['CMJ 反向纵跳', '3×1', '', '60–90 秒'],
      ['10 m 加速', '2×10 m', '90–95%', '2 分钟'],
      ['轻投篮', '5 分钟', '', ''],
    ]);
  });

  it('周日比赛：赛前热身 15–20 分钟', () => {
    expect(program.days.GAME!.warmup!.durationMin).toEqual({ min: 15, max: 20 });
    expect(program.days.GAME!.slots).toHaveLength(0);
  });
});

describe('跳跃次数与每周预算', () => {
  it('按计划每周独立跳跃数正好等于 PDF 预算 58 / 62 / 58 / 58 / 46', () => {
    expect([1, 2, 3, 4, 5].map((w) => plannedWeeklyJumps(program, w))).toEqual([58, 62, 58, 58, 46]);
    expect(program.rules.jumpBudget.byWeek).toEqual({ '1': 58, '2': 62, '3': 58, '4': 58, '5': 46 });
  });

  it('W6 无预算，只显示累计（按计划 15 次）', () => {
    expect(program.rules.jumpBudget.byWeek['6']).toBeUndefined();
    expect(plannedWeeklyJumps(program, 6)).toBe(15);
  });

  it('只有 plyo 计跳跃；篮球不计入预算', () => {
    for (const ex of Object.values(program.exercises)) expect(ex.jumpContacts > 0).toBe(ex.type === 'plyo');
    expect(program.rules.jumpBudget.countsBasketball).toBe(false);
    expect(program.rules.basketball.countsTowardJumpBudget).toBe(false);
  });
});

describe('规则参数', () => {
  const sub = (exerciseId: string) => program.rules.substitutions.find((s) => s.exerciseId === exerciseId)!;

  it('开关：没有六角杠 / 没有同伴 / 时间不够', () => {
    expect(program.rules.toggles.map((t) => t.id)).toEqual(['noHexBar', 'noPartner', 'timeShort']);
    expect(program.rules.toggles.find((t) => t.id === 'timeShort')!.dropPriority).toBe('accessory');
  });

  it('没有六角杠 → 杠铃硬拉 RPE 7', () => {
    expect(sub('hex_bar_deadlift')).toMatchObject({ toggle: 'noHexBar', replaceWith: 'barbell_deadlift', prescription: { intensity: { rpe: { min: 7, max: 7 } } } });
  });

  it('没有同伴 → 对抗改「15 秒有球移动 + 15 秒走动」循环，强度 80–85%；信号反应 COD 改回预定变向', () => {
    expect(sub('small_sided_game')).toMatchObject({ toggle: 'noPartner', replaceWith: 'solo_ball_intervals', prescription: { intensity: { percent: { min: 80, max: 85 } } } });
    expect(sub('small_sided_game').prescription.sets).toBeUndefined(); // 段数、段长、段间休息沿用当周
    expect(sub('reactive_cut')).toMatchObject({ toggle: 'noPartner', replaceWith: 'planned_cut' });
  });

  it('状态颜色阈值', () => {
    expect(program.rules.readiness.red.sorenessAtLeast).toBe(7);
    expect(program.rules.readiness.yellow.sorenessAtLeast).toBe(4);
  });

  it('YELLOW：跳跃/冲刺/COD 减约 40%（30–50%），力量 ×2/3、RPE ≤ 7，取消 RSA 与对抗', () => {
    const y = program.rules.adjustments.yellow;
    expect(y.volume).toMatchObject({ types: ['plyo', 'sprint', 'cod'], targetReducePct: 40, minReducePct: 30, maxReducePct: 50, minSets: 1 });
    expect(Math.round(3 * y.strength.setsFactor)).toBe(2);
    expect(y.strength.rpeCap).toBe(7);
    expect(y.cancelTags).toEqual(['rsa', 'scrimmage']);
    expect(program.exercises.rsa_15m!.tags).toContain('rsa');
    expect(program.exercises.small_sided_game!.tags).toContain('scrimmage');
  });

  it('RED：只有「无痛轻骑 15–25 分钟」和「休息」两个选项', () => {
    const red = program.rules.adjustments.red.options;
    expect(red.map((o) => o.id)).toEqual(['light_bike', 'rest']);
    expect(red[0]!.slots[0]!.prescription.durationMin).toEqual({ min: 15, max: 25 });
    expect(red[1]!.sessionStatus).toBe('rested');
  });

  it('进阶：末组 ≤ RPE 7 加重，RPE 8 保持，RPE ≥ 9 减 7.5%；W5、W6 不加重', () => {
    const p = program.rules.progression;
    expect(p.increase.maxLastSetRpe).toBe(7);
    expect(p.holdLastSetRpe).toBe(8);
    expect(p.decrease).toMatchObject({ minLastSetRpe: 9, loadPct: 7.5, default: 'reduceLoad' });
    expect(p.noIncreaseWeeks).toEqual([5, 6]);
    expect(p.incrementKg.upper).toEqual({ min: 1, max: 2.5, default: 2.5 });
    expect(p.incrementKg.lower).toEqual({ min: 2.5, max: 5, default: 2.5 });
  });

  it('冲刺停止：连续 2 次比最快慢 3% 以上', () => {
    expect(program.rules.sprintStop).toMatchObject({ consecutive: 2, slowerThanBestPct: 3 });
  });

  it('篮球联动参数', () => {
    const b = program.rules.basketball;
    expect(b.replaceTrainingDay).toMatchObject({ rpeAtLeast: 7, orIntenseFullCourt: true });
    expect(b.intenseFullCourtNextDay).toMatchObject({ triggerWeekday: 'fri', targetWeekday: 'sat', cancelTags: ['rsa', 'scrimmage'] });
    expect(b.plyoWarning).toMatchObject({ withinHours: 24, rpeAtLeast: 7 });
  });
});

describe('SPEC 第 8 节里与数据相关的用例', () => {
  it('W3 周一深蹲为 4×3', () => expect(vol(3, 'A', 'squat')).toBe('4×3'));
  it('W5 六角杠硬拉为 2×3', () => expect(vol(5, 'C', 'hex_dl')).toBe('2×3'));
  it('W1 周六无单脚起跳，W3 有', () => {
    expect(slotIds(1, 'E')).not.toContain('sl_takeoff');
    expect(slotIds(3, 'E')).toContain('sl_takeoff');
  });
  it('「时间不够」能删的 accessory 里没有冲刺', () => {
    for (const day of Object.values(program.days)) {
      for (const s of day.slots) if (program.exercises[s.exerciseId]!.type === 'sprint') expect(s.priority).toBe('main');
    }
  });
});
