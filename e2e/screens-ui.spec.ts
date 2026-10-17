/** 不是验收用例：深色界面改版截图（SCREENS=1 时才跑） */
import { test } from '@playwright/test';
import { checkIn, logUnit, openAt, openSlot } from './helpers';

test.skip(!process.env.SCREENS, '只在 SCREENS=1 时截图');
const out = (name: string) => `test-results/screens/${name}.png`;

test('深色界面：今天页弹层、训练中的休息计时', async ({ page }) => {
  await openAt(page, '2026-10-14', '07:30');
  await page.waitForTimeout(1600);
  await page.screenshot({ path: out('40-today-top') });
  await page.getByTestId('sleep-edit').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: out('41-today-sheet') });
  await page.keyboard.press('Escape');
  await checkIn(page, { soreness: 2 });
  await openSlot(page, 'lateral_jump');
  await logUnit(page, 'lateral_jump');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out('42-session-rest') });
});
