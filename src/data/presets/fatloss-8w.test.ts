/**
 * 「8 周减脂训练」预置计划：对照 8周减脂训练计划.pdf 的表格检查。
 */
import { describe, expect, it } from 'vitest';
import data from './fatloss-8w.json';
import { parseProgram } from '../../schema/validateProgram';
import { resolveAllSlots, resolveDay } from '../../domain/program';
import { formatIntensity, formatVolume } from '../../domain/format';
import { shiftProgramStart } from '../presets';

const p = parseProgram(data);
const vol = (w: number, d: string, id: string) => {
  const s = resolveAllSlots(p, w, d).find((x) => x.slotId === id)!;
  return s.enabled ? formatVolume(s.prescription, s.exercise) : '—';
};
const text = (w: number, d: string, id: string) => formatIntensity(resolveDay(p, w, d).find((x) => x.slotId === id)!.prescription.intensity);

describe('8 周减脂训练', () => {
  it('通过 schema 和跨字段检查', () => {
    expect(p.weeks).toHaveLength(8);
    expect(p.schedules.regular).toEqual({ mon: 'LA', tue: 'UA', wed: 'SW', thu: 'LB', fri: 'UB', sat: 'BB', sun: 'REST' });
  });

  it('主项按周重量（p6 表）', () => {
    expect([1, 2, 3, 5, 6, 7, 8].map((w) => text(w, 'LA', 'squat').match(/(\d+) lb/)![1])).toEqual(['205', '215', '220', '215', '220', '225', '205']);
    expect([1, 2, 3, 5, 6, 7, 8].map((w) => text(w, 'UA', 'bench').match(/(\d+) lb/)![1])).toEqual(['175', '180', '180', '180', '185', '185', '175']);
    expect(text(1, 'LB', 'hex_dl')).toContain('测试');
    expect(text(7, 'LB', 'hex_dl')).toContain('W + 40 lb');
    expect(vol(1, 'LA', 'squat')).toBe('4×5');
    expect(vol(1, 'LB', 'hex_dl')).toBe('3×5');
  });

  it('第 4 周减载：组数减半，主项按表，单车间歇不做', () => {
    expect(vol(4, 'LA', 'squat')).toBe('3×5');
    expect(text(4, 'LA', 'squat')).toContain('185 lb');
    expect(vol(4, 'UA', 'bench')).toBe('3×5');
    expect(vol(4, 'LB', 'hex_dl')).toBe('2×5');
    expect(vol(4, 'LA', 'split_squat')).toBe('2×8/侧');
    expect(vol(4, 'UB', 'pull_up')).toBe('2×6–8');
    expect(vol(4, 'UA', 'bike_hiit')).toBe('—');
    expect(vol(5, 'UA', 'bike_hiit')).toBe('10 分钟');
    expect(vol(4, 'SW', 'swim')).toBe('30–45 分钟');
  });

  it('换开始日期：所有周次跟着平移，仍然通过校验', () => {
    const shifted = parseProgram(shiftProgramStart(data, '2026-11-30'));
    expect(shifted.startDate).toBe('2026-11-30');
    expect(shifted.endDate).toBe('2027-01-24');
    expect(shifted.weeks.map((w) => w.startDate).slice(0, 2)).toEqual(['2026-11-30', '2026-12-07']);
  });
});
