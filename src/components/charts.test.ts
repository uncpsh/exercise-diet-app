import { describe, expect, it } from 'vitest';
import { niceTicks } from './charts';

describe('坐标刻度', () => {
  it('最上面的刻度不低于最大值', () => {
    expect(niceTicks(0, 640)).toEqual([0, 200, 400, 600, 800]);
    expect(niceTicks(100, 105)).toEqual([100, 102, 104, 106]);
    expect(niceTicks(0, 1)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(78, 78)[0]).toBeLessThan(78);
  });
});
