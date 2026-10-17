/** SPEC 第 11 节端到端 14–16：喝水、同步睡眠预填、手动改睡眠不被同步覆盖 */
import { expect, test, type Page } from '@playwright/test';
import { HealthSyncPayloadSchema, toDayRecord, type HealthDayRecord } from '../src/schema/health';
import { openAt } from './helpers';

const TOKEN = 'e2e-test-token-not-a-secret';

/** 按快捷指令的格式造一晚的数据（北京时间），再用服务器同样的函数转成存储格式 */
function night(wakeDate: string, bed: string, wake: string, prevDate: string, extra: Record<string, unknown> = {}): HealthDayRecord {
  const bedDate = bed > wake ? prevDate : wakeDate;
  const payload = HealthSyncPayloadSchema.parse({
    sentAt: `${wakeDate}T${wake}:30+08:00`,
    sleep: [
      { start: `${bedDate}T${bed}:00+08:00`, end: `${wakeDate}T${wake}:00+08:00`, value: '核心睡眠' },
      { start: `${bedDate}T${bed}:00+08:00`, end: `${wakeDate}T${wake}:00+08:00`, value: '卧床' },
    ],
    ...extra,
  });
  return toDayRecord(payload, Date.parse(`${wakeDate}T${wake}:45+08:00`));
}

const prev = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** 让 /api/health-sync 返回这些天；检查请求带了令牌 */
async function mockHealth(page: Page, days: () => HealthDayRecord[]) {
  const auth: (string | null)[] = [];
  await page.route('**/api/health-sync**', (route) => {
    auth.push(route.request().headers().authorization ?? null);
    if (route.request().headers().authorization !== `Bearer ${TOKEN}`) return route.fulfill({ status: 401, json: { error: '令牌不对', code: 'unauthorized' } });
    const list = days();
    return route.fulfill({ json: { days: list, lastReceivedAt: Math.max(...list.map((d) => d.receivedAt)) } });
  });
  return auth;
}

async function saveToken(page: Page) {
  await page.goto('/settings');
  await page.getByLabel('同步令牌').fill(TOKEN);
  await page.getByRole('button', { name: '保存令牌' }).click();
  await expect(page.getByTestId('sync-message')).toContainText(/同步完成/);
}

test('14. 喝水：点三次 +250ml → 显示 750ml → 撤销 → 500ml', async ({ page }) => {
  await openAt(page, '2026-10-14', '10:00');
  const card = page.getByTestId('water-card');
  for (let i = 0; i < 3; i++) await card.getByRole('button', { name: '加一杯 250 ml' }).click();
  await expect(page.getByTestId('water-today')).toHaveText('750');
  await card.getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('water-today')).toHaveText('500');
  // 训练日提示一句多喝水
  await expect(page.getByTestId('water-reminder')).toHaveText('💧 训练日记得多喝水');
  // 详情页能看到两条记录
  await card.getByRole('link').click();
  await expect(page.getByTestId('water-row')).toHaveCount(2);
  await expect(page.getByTestId('water-total')).toContainText('500');
});

test('15. 模拟同步一晚 6 小时睡眠（基线 7.5 小时）→ 今天页显示睡眠 → 开始训练时预填「明显不足」，建议 YELLOW', async ({ page }) => {
  // 前 7 晚都是 23:00–06:30（7.5 小时），昨晚 00:30–06:30（6 小时）
  const days = ['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11', '2026-10-12', '2026-10-13'].map((d) => night(d, '23:00', '06:30', prev(d)));
  days.push(
    night('2026-10-14', '00:30', '06:30', '2026-10-13', {
      steps: [
        { start: '2026-10-13T00:00:00+08:00', end: '2026-10-14T00:00:00+08:00', value: 9412 },
        { start: '2026-10-14T00:00:00+08:00', end: '2026-10-14T06:30:00+08:00', value: 812 },
      ],
    }),
  );
  const auth = await mockHealth(page, () => days);

  await openAt(page, '2026-10-14', '07:30');
  await expect(page.getByTestId('sync-corner').first()).toHaveText('今日未同步');
  await expect(page.getByRole('link', { name: '手动同步帮助' })).toBeVisible();
  await saveToken(page);
  expect(auth.every((a) => a === `Bearer ${TOKEN}`)).toBe(true);

  await page.goto('/');
  await expect(page.getByTestId('sleep-value')).toHaveText('6小时0分');
  await expect(page.getByTestId('sleep-card')).toContainText('00:30–06:30');
  await expect(page.getByTestId('sleep-card').getByTestId('sync-corner')).toHaveText('上次同步 06:30');
  // 步数卡片以昨天全天为主，下面是今天截至上次同步
  await expect(page.getByTestId('steps-value')).toHaveText('9,412');
  await expect(page.getByTestId('steps-today')).toHaveText('今天截至 06:30 812 步');

  await page.getByRole('button', { name: '开始训练' }).click();
  await expect(page.getByTestId('sleep-prefill')).toContainText('昨晚睡了 6 小时（平时 7 小时 30 分），比平时少 1 小时 30 分');
  await expect(page.getByRole('radiogroup', { name: '昨晚睡眠' }).getByRole('radio', { name: '明显不足' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: '腿部酸痛 1', exact: true }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  await expect(page.getByText('睡眠明显不足')).toBeVisible();
  await page.getByRole('button', { name: '热身完成' }).click();
  await page.getByRole('radiogroup', { name: '热身感受' }).getByRole('radio', { name: '轻快' }).click();
  await expect(page.getByRole('radiogroup', { name: '今天的状态' }).getByRole('radio', { name: 'YELLOW' })).toHaveAttribute('aria-checked', 'true');
});

test('16. 手动改睡眠后再次同步，手动值不变', async ({ page }) => {
  let version = 1;
  await mockHealth(page, () => [version === 1 ? night('2026-10-14', '23:00', '06:00', '2026-10-13') : night('2026-10-14', '22:30', '06:10', '2026-10-13')]);
  await openAt(page, '2026-10-14', '08:00');
  await saveToken(page);
  await page.goto('/');
  await expect(page.getByTestId('sleep-value')).toHaveText('7小时0分');

  // 手表把午夜醒来的时间也算进去了，我改成实际的 23:30–07:15
  await page.getByTestId('sleep-edit').click();
  await page.getByLabel('入睡时间').fill('23:30');
  await page.getByLabel('起床时间').fill('07:15');
  await expect(page.getByTestId('sleep-preview')).toContainText('睡了 7 小时 45 分');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByTestId('sleep-value')).toHaveText('7小时45分');
  await expect(page.getByTestId('sleep-card')).toContainText('手动');

  // 快捷指令又发了一次（数据变了），再同步
  version = 2;
  await page.goto('/settings');
  await page.getByRole('button', { name: '立即同步' }).click();
  await expect(page.getByTestId('sync-message')).toContainText('同步完成');
  await page.goto('/');
  await expect(page.getByTestId('sleep-value')).toHaveText('7小时45分');
  await expect(page.getByTestId('sleep-card')).toContainText('23:30–07:15');

  // 改回手表数据 → 用最新的同步值
  await page.getByTestId('sleep-edit').click();
  await page.getByRole('button', { name: '改回手表数据' }).click();
  await expect(page.getByTestId('sleep-value')).toHaveText('7小时40分');
});

test('截图：今天页卡片网格、喝水页、开练问卷（SCREENS=1 时才跑）', async ({ page }) => {
  test.skip(!process.env.SCREENS, '只在 SCREENS=1 时截图');
  const days = ['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11', '2026-10-12', '2026-10-13'].map((d, i) =>
    night(d, '23:00', '06:30', prev(d), {
      hrv: [{ start: `${d}T03:00:00+08:00`, end: `${d}T03:01:00+08:00`, value: [48, 52, 46, 54, 50, 56, 44][i] }],
      restingHeartRate: [{ start: `${d}T06:00:00+08:00`, end: `${d}T06:20:00+08:00`, value: 52 }],
    }),
  );
  days.push(
    night('2026-10-14', '00:30', '06:30', '2026-10-13', {
      hrv: [{ start: '2026-10-14T03:00:00+08:00', end: '2026-10-14T03:01:00+08:00', value: 38 }],
      restingHeartRate: [{ start: '2026-10-14T06:00:00+08:00', end: '2026-10-14T06:20:00+08:00', value: 55 }],
      steps: [
        { start: '2026-10-13T00:00:00+08:00', end: '2026-10-14T00:00:00+08:00', value: 9412 },
        { start: '2026-10-14T00:00:00+08:00', end: '2026-10-14T06:30:00+08:00', value: 812 },
      ],
    }),
  );
  await mockHealth(page, () => days);
  await openAt(page, '2026-10-14', '07:30', '/diet');
  await page.getByRole('radiogroup', { name: '性别' }).getByRole('radio', { name: '男' }).click();
  await page.getByRole('spinbutton', { name: '年龄' }).fill('30');
  await page.getByRole('spinbutton', { name: '身高' }).fill('180');
  await page.getByRole('spinbutton', { name: '体重' }).fill('80');
  await page.getByRole('radiogroup', { name: '目标' }).getByRole('radio', { name: '维持' }).click();
  await page.getByRole('button', { name: '开始记录饮食' }).click();
  await saveToken(page);
  await page.waitForTimeout(1600); // 等入场动画播完
  await page.screenshot({ path: 'test-results/screens/13-settings-sync.png', fullPage: true });
  await page.goto('/');
  await page.getByTestId('water-card').getByRole('button', { name: '加 500 ml' }).click();
  await page.getByTestId('sleep-value').waitFor();
  await page.waitForTimeout(1600); // 等入场动画播完
  await page.screenshot({ path: 'test-results/screens/11-today-grid.png', fullPage: true });
  await page.getByTestId('water-card').getByRole('link').click();
  await page.waitForTimeout(1600); // 等入场动画播完
  await page.screenshot({ path: 'test-results/screens/12-water.png', fullPage: true });
  await page.goto('/');
  await page.getByRole('button', { name: '开始训练' }).click();
  await page.getByTestId('watch-alert').waitFor();
  await page.waitForTimeout(1600); // 等入场动画播完
  await page.screenshot({ path: 'test-results/screens/14-checkin-prefill.png', fullPage: true });
});
