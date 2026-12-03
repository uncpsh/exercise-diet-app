/** 计划结束后一键导入预置计划；「其他计划…」直接滚到设置里的训练计划那一栏 */
import { expect, test } from '@playwright/test';
import { checkIn, openAt } from './helpers';

test('计划结束 → 一键导入「8 周减脂训练」，从本周一开始，今天就是下肢 B', async ({ page }) => {
  await openAt(page, '2026-12-03', '09:00');
  await expect(page.getByRole('heading', { name: '计划已结束' })).toBeVisible();

  await page.getByRole('button', { name: '开始「8 周减脂训练」' }).click();
  const sheet = page.getByRole('dialog', { name: '导入「8 周减脂训练」' });
  await expect(sheet.getByRole('radio', { name: '本周一 11/30' })).toHaveAttribute('aria-checked', 'true');
  await expect(sheet.getByTestId('preset-range')).toContainText('11/30（周一）– 1/24');
  await sheet.getByRole('button', { name: '导入并开始' }).click();

  await expect(page.getByTestId('day-line')).toHaveText('W1 · 周四 · 下肢 B · 高负荷');
  await checkIn(page);
  await expect(page.getByTestId('slot-hex_dl')).toContainText('六角杠硬拉');

  // 设置里显示当前计划，可以切回原来的计划
  await page.goto('/settings#program');
  await expect(page.getByText('当前：8 周减脂训练')).toBeInViewport();
  await expect(page.getByRole('button', { name: '切回内置计划' })).toBeVisible();
});

test('「其他计划…」打开设置并停在训练计划那一栏', async ({ page }) => {
  await openAt(page, '2026-12-03', '09:00');
  await page.getByRole('link', { name: '其他计划…' }).click();
  await expect(page).toHaveURL(/\/settings#program$/);
  await expect(page.getByRole('heading', { name: '训练计划' })).toBeInViewport();
  await expect(page.getByRole('button', { name: '导入「8 周减脂训练」' })).toBeInViewport();
});
