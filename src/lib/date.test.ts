import { describe, expect, it } from 'vitest';
import { addDays, diffDays, isValidIsoDate, todayLocal, weekdayOf } from './date';

describe('本地日历日', () => {
  it('加减天数跨月、跨年、闰年', () => {
    expect(addDays('2026-09-30', 1)).toBe('2026-10-01');
    expect(addDays('2026-11-01', -42)).toBe('2026-09-20');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(diffDays('2026-09-21', '2026-11-01')).toBe(41);
  });

  it('星期', () => {
    expect(weekdayOf('2026-09-21')).toBe('mon');
    expect(weekdayOf('2026-10-15')).toBe('thu');
    expect(weekdayOf('2026-11-01')).toBe('sun');
  });

  it('非法日期', () => {
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-9-21')).toBe(false);
    expect(isValidIsoDate('2026-09-21')).toBe(true);
  });

  it('今天按本地时区的年月日，不是 UTC', () => {
    // 本地 10/15 00:30 —— 在 UTC+8 时 UTC 日期还是 10/14
    expect(todayLocal(new Date(2026, 9, 15, 0, 30))).toBe('2026-10-15');
    expect(todayLocal(new Date(2026, 9, 14, 23, 59))).toBe('2026-10-14');
  });
});
