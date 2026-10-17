/** 不是验收用例：饮食页改版截图（SCREENS=1 时才跑） */
import { test } from '@playwright/test';
import { openAt } from './helpers';

test.skip(!process.env.SCREENS, '只在 SCREENS=1 时截图');
const out = (name: string) => `test-results/screens/${name}.png`;

test('饮食页改版截图', async ({ page }) => {
  await page.route('**/api/estimate-food', (r) => r.fulfill({ json: { configured: true, model: 'mock' } }));
  await openAt(page, '2026-10-14', '12:30');
  await page.goto('/diet');
  await page.getByRole('radiogroup', { name: '性别' }).getByRole('radio', { name: '男' }).click();
  await page.getByRole('spinbutton', { name: '年龄' }).fill('30');
  await page.getByRole('spinbutton', { name: '身高' }).fill('180');
  await page.getByRole('spinbutton', { name: '体重' }).fill('80');
  await page.getByRole('radiogroup', { name: '目标' }).getByRole('radio', { name: '维持' }).click();
  await page.getByRole('button', { name: '开始记录饮食' }).click();
  for (const [q, g] of [['鸡胸', '150'], ['米饭', '200']] as const) {
    await page.getByRole('button', { name: '记一餐' }).click();
    await page.getByRole('button', { name: /搜索食物/ }).click();
    await page.getByRole('searchbox', { name: '搜索食物' }).fill(q);
    await page.getByTestId('food-result').first().click();
    await page.getByRole('spinbutton', { name: /吃了多少/ }).fill(g);
    await page.getByRole('button', { name: '加入这一餐' }).click();
    await page.getByRole('button', { name: '保存' }).click();
  }
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('20-diet-page') });
  await page.screenshot({ path: out('21-diet-page-full'), fullPage: true });
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out('22-methods') });
  await page.getByRole('button', { name: /搜索食物/ }).click();
  await page.getByRole('searchbox', { name: '搜索食物' }).fill('jd');
  await page.waitForTimeout(600);
  await page.screenshot({ path: out('23-search') });
});
