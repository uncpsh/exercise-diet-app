/**
 * 本地联调（不是自动验收用例）：用 curl 把模拟的快捷指令数据发到本地开发服务器后，确认 App 能正确显示。
 * 步骤见 SHORTCUT.md 末尾「在电脑上模拟」。只在设置了 LOCAL_SYNC_URL 和 LOCAL_SYNC_TOKEN 时运行：
 *   LOCAL_SYNC_URL=http://localhost:5180 LOCAL_SYNC_TOKEN=... npx playwright test e2e/local-sync.spec.ts --project="iPhone 13"
 */
import { expect, test } from '@playwright/test';

const URL = process.env.LOCAL_SYNC_URL;
const TOKEN = process.env.LOCAL_SYNC_TOKEN;
test.skip(!URL || !TOKEN, '只在本地联调时运行');
// 用这台电脑的时区和真实时间，和 curl 发出去的数据一致
test.use({ timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone });

test('curl 发的数据 → App 拉取 → 今天页显示睡眠和步数 → 进度页有趋势', async ({ page }) => {
  await page.goto(`${URL}/settings`);
  await page.getByLabel('同步令牌').fill(TOKEN!);
  await page.getByRole('button', { name: '保存令牌' }).click();
  await expect(page.getByTestId('sync-message')).toContainText('同步完成');
  await expect(page.getByTestId('sync-times')).not.toContainText('还没有');

  await page.goto(`${URL}/`);
  await expect(page.getByTestId('sleep-value')).toHaveText('6小时0分');
  await expect(page.getByTestId('sleep-card').getByTestId('sync-corner')).toContainText('上次同步');
  // 步数卡片以昨天全天为主，下面是今天截至上次同步
  await expect(page.getByTestId('steps-value')).toHaveText('9,412');
  await expect(page.getByTestId('steps-today')).toContainText(/今天截至 \d{2}:\d{2} 812 步/);
  await page.screenshot({ path: 'test-results/screens/15-local-sync-today.png', fullPage: true });

  await page.goto(`${URL}/progress`);
  await expect(page.getByRole('img', { name: '最近 30 天睡眠趋势' })).toBeVisible();
  await page.getByRole('heading', { name: /睡眠与手表/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/screens/16-local-sync-progress.png', fullPage: true });
});
