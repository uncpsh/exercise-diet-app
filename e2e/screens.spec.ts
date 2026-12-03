/** 不是验收用例：给主要页面截图，方便人工检查布局（SCREENS=1 时才跑） */
import { test } from '@playwright/test';
import { checkIn, completeSlot, finishSession, jumpTo, openAt, openSlot } from './helpers';

test.skip(!process.env.SCREENS, '只在 SCREENS=1 时截图');

const out = (name: string) => `test-results/screens/${name}.png`;

test('主要页面截图', async ({ page }) => {
  await openAt(page, '2026-10-14');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('01-today-wed'), fullPage: true });
  await checkIn(page, { soreness: 5 });
  await openSlot(page, 'hex_dl');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('03-session-hex'), fullPage: true });
  await page.goto('/plan');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('04-plan'), fullPage: true });
});

test('进度页截图', async ({ page }) => {
  await openAt(page, '2026-09-21');
  await checkIn(page);
  await completeSlot(page, 'squat', { weight: 100, rpe: 7 });
  await finishSession(page, { minutes: 70, rpe: 7 });
  for (const [date, w] of [['2026-09-28', 102.5], ['2026-10-05', 105]] as const) {
    await jumpTo(page, date);
    await checkIn(page);
    await completeSlot(page, 'squat', { weight: w, rpe: 7 });
    await finishSession(page, { minutes: 80, rpe: 8 });
  }
  await page.goto('/progress');
  await page.getByText('每周总负荷').waitFor();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('06-progress'), fullPage: true });
  await page.goto('/progress/back_squat');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('07-squat'), fullPage: true });
  await page.goto('/session/x');
});

test('饮食页截图', async ({ page }) => {
  await page.route('**/api/estimate-food', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { configured: true, model: 'mock' } })
      : route.fulfill({ json: { items: [{ name: '宫保鸡丁盖饭', portion: '1 份（约 450 g）', kcal: 752, proteinG: 31.3, carbsG: 96, fatG: 24, confidence: 'medium' }], note: '按常见做法估算' } }),
  );
  await openAt(page, '2026-10-16', '12:30');
  await page.goto('/diet');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('08-diet-onboarding'), fullPage: true });
  await page.getByRole('radiogroup', { name: '性别' }).getByRole('radio', { name: '男' }).click();
  await page.getByRole('spinbutton', { name: '年龄' }).fill('30');
  await page.getByRole('spinbutton', { name: '身高' }).fill('180');
  await page.getByRole('spinbutton', { name: '体重' }).fill('80');
  await page.getByRole('radiogroup', { name: '目标' }).getByRole('radio', { name: '维持' }).click();
  await page.getByRole('button', { name: '开始记录饮食' }).click();
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('09-new-meal'), fullPage: true });
  await page.getByRole('button', { name: /文字描述/ }).click();
  await page.getByRole('textbox').fill('宫保鸡丁盖饭');
  await page.getByRole('button', { name: 'AI 估算' }).click();
  await page.getByRole('heading', { name: '确认这一餐' }).waitFor();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('10-confirm'), fullPage: false });
  await page.getByRole('button', { name: '保存' }).click();
  await page.goto('/');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('11-today-diet'), fullPage: true });
  await page.goto('/settings');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('12-settings'), fullPage: true });
});

test('设置页和计划页截图', async ({ page }) => {
  await openAt(page, '2026-10-14');
  await page.goto('/settings');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out('30-settings'), fullPage: true });
  await page.goto('/plan');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out('31-plan') });
  await page.goto('/');
  await page.getByRole('button', { name: '+ 记一笔' }).click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: out('32-sheet') });
});
