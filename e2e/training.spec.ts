/** SPEC 第 11 节端到端 1–8（iPhone 视口，固定日期，Asia/Shanghai） */
import { expect, test } from '@playwright/test';
import { checkIn, completeSlot, finishSession, jumpTo, logUnit, openAt, openSlot, slot } from './helpers';

test('1. GREEN 完成一整节周一训练，今天页显示完成', async ({ page }) => {
  await openAt(page, '2026-09-21', '07:00');
  await expect(page.getByTestId('day-line')).toHaveText('W1 · 周一 · A 日 · 高负荷');
  await checkIn(page, { soreness: 1 });
  await expect(page.getByRole('button', { name: /状态 GREEN/ })).toBeVisible();

  for (const id of ['pogo', 'cmj', 'broad_jump', 'split_start', 'accel_10']) await completeSlot(page, id);
  await completeSlot(page, 'squat', { weight: 100, rpe: 7 });
  await completeSlot(page, 'rdl', { weight: 80, rpe: 7 });
  await completeSlot(page, 'calf_raise', { weight: 40, rpe: 7 });
  await completeSlot(page, 'row', { weight: 30, rpe: 8 });
  await completeSlot(page, 'dead_bug');

  await finishSession(page, { minutes: 85, rpe: 7, soreness: 3 });
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('day-status')).toHaveText('A 日 · 完成');
  await expect(page.locator('dl').getByText('595')).toBeVisible(); // 负荷 = 85 × 7（训练圆环中间也会显示）
  await expect(page.getByTestId('jump-budget')).toContainText('26 / 58'); // 16 + 6 + 4
});

test('2. 训练中途刷新页面，恢复到原位置，已记录的组不丢', async ({ page }) => {
  await openAt(page, '2026-09-21');
  await checkIn(page);
  await completeSlot(page, 'pogo');
  await logUnit(page, 'cmj');
  const url = page.url();

  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(slot(page, 'pogo')).toHaveAttribute('data-progress', 'done');
  await expect(slot(page, 'cmj')).toHaveAttribute('data-progress', 'partial');
  await expect(slot(page, 'cmj')).toHaveAttribute('data-logged', '1');
  await expect(slot(page, 'cmj').locator('button[aria-expanded]').first()).toHaveAttribute('aria-expanded', 'true');

  // 关掉 App 再从首页打开，也直接回到训练
  await page.goto('/');
  await expect(page).toHaveURL(url);
});

test('3. 上次深蹲 3×3 末组 RPE 7 → 下次显示 +2.5 kg 和理由', async ({ page }) => {
  await openAt(page, '2026-09-21');
  await checkIn(page);
  await completeSlot(page, 'squat', { weight: 100, rpe: 7 });
  await finishSession(page, { minutes: 40 });
  await expect(page.getByTestId('day-status')).toHaveText('A 日 · 部分完成');

  await jumpTo(page, '2026-09-28');
  await checkIn(page);
  await openSlot(page, 'squat');
  await expect(slot(page, 'squat').getByTestId('suggested-weight')).toHaveText('102.5 kg');
  await expect(slot(page, 'squat').getByTestId('suggestion-reason')).toHaveText('上次 3×3 全部完成，末组 RPE 7 → +2.5 kg');
  await expect(slot(page, 'squat').getByRole('spinbutton', { name: /重量/ })).toHaveValue('102.5');
});

test('4. YELLOW 周三：处方被改写，原处方有删除线', async ({ page }) => {
  await openAt(page, '2026-10-14');
  await checkIn(page, { soreness: 5 });
  await expect(page.getByRole('button', { name: /状态 YELLOW/ })).toBeVisible();
  const stop = slot(page, 'run_in_stop');
  await expect(stop.locator('del')).toHaveText('4×10 m');
  await expect(stop).toContainText('2×10 m');
  const hex = slot(page, 'hex_dl');
  await expect(hex.locator('del')).toHaveText('3×3');
  await expect(hex).toContainText('2×3');
  await openSlot(page, 'hex_dl');
  await expect(hex.locator('del', { hasText: 'RPE 7–8' })).toBeVisible();
  await expect(hex).toContainText('RPE 7');
  // conditioning / 动作本身不变的项目没有删除线
  await expect(slot(page, 'carry').locator('del')).toHaveText('2×20 m/侧');
});

test('5. 训练中途从 GREEN 改为 YELLOW：已完成的不变，未完成的被改写', async ({ page }) => {
  await openAt(page, '2026-10-14');
  await checkIn(page);
  await completeSlot(page, 'lateral_jump');
  await expect(slot(page, 'run_in_stop').locator('del')).toHaveCount(0);

  await page.getByRole('button', { name: /状态 GREEN/ }).click();
  await page.getByRole('dialog', { name: '修改今天的状态' }).getByRole('button', { name: /^YELLOW/ }).click();
  await expect(page.getByRole('button', { name: /状态 YELLOW/ })).toBeVisible();

  const lateral = slot(page, 'lateral_jump');
  await expect(lateral).toHaveAttribute('data-progress', 'done');
  await expect(lateral.locator('del')).toHaveCount(0);
  await expect(lateral).toContainText('2×2/侧');
  await expect(slot(page, 'run_in_stop').locator('del')).toHaveText('4×10 m');
  await expect(slot(page, 'run_in_stop')).toContainText('2×10 m');
});

test('6. RED：选择休息，当天记为休息', async ({ page }) => {
  await openAt(page, '2026-10-14');
  await checkIn(page, { pain: true });
  await expect(page.getByRole('heading', { name: '今天状态 RED' })).toBeVisible();
  await expect(page.getByRole('button', { name: '无痛轻骑 15–25 分钟' })).toBeVisible();
  await page.getByRole('button', { name: '休息', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('day-status')).toHaveText('今天休息');
  await page.getByRole('link', { name: '计划' }).click();
  await expect(page.locator('[data-date="2026-10-14"]')).toHaveAttribute('data-status', 'rested');
});

test('7. 周五记激烈全场 → 周六今天页显示取消 RSA 和对抗及原因', async ({ page }) => {
  await openAt(page, '2026-10-16', '20:30');
  await page.getByRole('button', { name: '+ 记一笔' }).click();
  const sheet = page.getByRole('dialog', { name: '记一笔篮球' });
  await sheet.getByRole('radio', { name: '野球' }).click();
  await sheet.getByRole('spinbutton', { name: '时长（分钟）' }).fill('90');
  await sheet.getByRole('radio', { name: '篮球 RPE 8', exact: true }).click();
  await sheet.getByRole('radio', { name: '激烈全场' }).click();
  await sheet.getByRole('button', { name: '保存' }).click();
  await expect(page.getByText('明天（周六）的 RSA 与对抗会自动取消')).toBeVisible();
  await page.getByRole('button', { name: '好的' }).click();

  await jumpTo(page, '2026-10-17', '09:00');
  await expect(page.getByTestId('fullcourt-banner')).toContainText('今天取消 RSA 与对抗，改为恢复');
  await page.getByRole('button', { name: /^展开全部/ }).click();
  for (const id of ['rsa', 'ssg']) {
    const row = page.locator(`[data-slot="${id}"]`);
    await expect(row).toContainText('周五全场后取消');
  }
  await expect(page.locator('[data-slot="recovery_bike"]')).toContainText('单车 Zone 2（恢复）');
});

test('8. 挪训练日：周四改练周五的 D，周五变为「已挪走」', async ({ page }) => {
  await openAt(page, '2026-10-15');
  await expect(page.getByTestId('day-status')).toHaveText('今天休息');
  await page.getByRole('button', { name: '改练本周其他训练日' }).click();
  const sheet = page.getByRole('dialog', { name: '改练本周其他训练日' });
  await sheet.getByRole('button', { name: /D 日/ }).click();
  await expect(page.getByTestId('day-line')).toHaveText('W4 · 周四 · D 日 · 低负荷');
  await expect(page.getByText('从 10/16 周五 挪来')).toBeVisible();

  await page.goto('/day/2026-10-16');
  await expect(page.getByTestId('day-status')).toHaveText('已挪走');
  await page.goto('/plan');
  await expect(page.locator('[data-date="2026-10-16"]')).toHaveAttribute('data-status', 'moved_away');
  await expect(page.locator('[data-date="2026-10-15"]')).toContainText('D');
});
