/** SPEC 第 11 节端到端 9–13、17（AI 和扫码全部 mock，不调用真实 API） */
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { checkIn, completeSlot, finishSession, openAt } from './helpers';

// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function mockAi(page: Page, post: { status?: number; json: unknown } | 'not_configured') {
  const posts: unknown[] = [];
  await page.route('**/api/estimate-food', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: post === 'not_configured' ? { configured: false, model: null } : { configured: true, model: 'mock' } });
    }
    posts.push(route.request().postDataJSON());
    if (post === 'not_configured') return route.fulfill({ status: 503, json: { code: 'not_configured', error: '未配置' } });
    return route.fulfill({ status: post.status ?? 200, json: post.json });
  });
  return posts;
}

async function setUpProfile(page: Page) {
  await page.goto('/diet');
  await page.getByRole('radiogroup', { name: '性别' }).getByRole('radio', { name: '男' }).click();
  await page.getByRole('spinbutton', { name: '年龄' }).fill('30');
  await page.getByRole('spinbutton', { name: '身高' }).fill('180');
  await page.getByRole('spinbutton', { name: '体重' }).fill('80');
  await page.getByRole('radiogroup', { name: '目标' }).getByRole('radio', { name: '维持' }).click();
  await page.getByRole('button', { name: '开始记录饮食' }).click();
  await expect(page.getByTestId('diet-ring')).toBeVisible();
}

test('9. 拍照记一餐（mock AI）→ 确认页改份量 → 保存 → 今天页热量和蛋白质进度更新', async ({ page }) => {
  const posts = await mockAi(page, {
    json: {
      items: [
        { name: '宫保鸡丁盖饭', portion: '1 份（约 450 g）', kcal: 752, proteinG: 31.3, carbsG: 96, fatG: 24, confidence: 'medium' },
        { name: '无糖豆浆', portion: '1 杯（约 250 ml）', kcal: 80, proteinG: 7, carbsG: 3, fatG: 4, confidence: 'high' },
      ],
      note: '按常见做法估算',
    },
  });
  await openAt(page, '2026-10-14', '12:30');
  await setUpProfile(page);
  await page.goto('/');
  // C 日高负荷：1780 × 1.8 = 3204 kcal；蛋白质 80 × 1.8 = 144 g
  await expect(page.getByTestId('diet-reason')).toHaveText('高负荷日（C 日）');
  await expect(page.getByRole('progressbar', { name: '热量进度' })).toHaveAttribute('aria-valuemax', '3204');
  await expect(page.getByRole('progressbar', { name: '热量进度' })).toHaveAttribute('aria-valuenow', '0');

  await page.getByRole('button', { name: '记一餐' }).click();
  await expect(page.getByRole('radiogroup', { name: '餐次' }).getByRole('radio', { name: '午餐' })).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('photo-camera').setInputFiles({ name: 'lunch.png', mimeType: 'image/png', buffer: PNG });

  await expect(page.getByRole('heading', { name: '确认这一餐' })).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ image: { mediaType: 'image/jpeg' } });
  await expect(page.getByTestId('meal-total')).toContainText('832 kcal');
  // 第 1 项份量 ×1.25：752 → 940 kcal，31.3 → 39.1 g
  await page.getByRole('button', { name: '第 1 项多一点' }).click();
  await expect(page.getByTestId('servings').first()).toHaveText('×1.25');
  await expect(page.getByRole('spinbutton', { name: '第 1 项热量' })).toHaveValue('940');
  await expect(page.getByRole('spinbutton', { name: '第 1 项蛋白质' })).toHaveValue('39.1');
  await expect(page.getByTestId('meal-total')).toContainText('1020 kcal');
  await page.getByRole('button', { name: '保存' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('ring-kcal-value')).toHaveText('1020');
  await expect(page.getByTestId('ring-protein-value')).toHaveText('46');
  await expect(page.getByRole('progressbar', { name: '热量进度' })).toHaveAttribute('aria-valuenow', '1020');

  // 照片不保存，只有缩略图
  await page.goto('/diet');
  await expect(page.getByTestId('meal-row')).toHaveCount(1);
  await expect(page.getByTestId('meal-row').locator('img')).toHaveAttribute('src', /^data:image\/jpeg/);
});

test('10. AI 失败 → 提示并转手动记录，保留已输入的内容', async ({ page }) => {
  await mockAi(page, { status: 502, json: { code: 'ai_error', error: 'AI 服务出错（500），请手动记录。' } });
  await openAt(page, '2026-10-14', '19:00');
  await setUpProfile(page);
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: /文字描述/ }).click();
  await page.getByRole('textbox').fill('一碗牛肉面');
  await page.getByRole('button', { name: 'AI 估算' }).click();
  await expect(page.getByTestId('ai-error')).toHaveText('AI 服务出错（500），请手动记录。');

  await page.getByRole('button', { name: '改为手动记录' }).click();
  await expect(page.getByRole('textbox', { name: '第 1 项名称' })).toHaveValue('一碗牛肉面');
  await page.getByRole('spinbutton', { name: '第 1 项热量' }).fill('650');
  await page.getByRole('spinbutton', { name: '第 1 项蛋白质' }).fill('30');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('meal-row')).toContainText('一碗牛肉面');
  await expect(page.getByTestId('diet-eaten')).toHaveText('650');
});

test('附加：未配置 key 时 AI 按钮显示「未配置」，其他功能照常', async ({ page }) => {
  await mockAi(page, 'not_configured');
  await openAt(page, '2026-10-14', '19:00');
  await setUpProfile(page);
  await page.getByRole('button', { name: '记一餐' }).click();
  await expect(page.getByTestId('ai-status')).toContainText('AI 估算未配置');
  await expect(page.getByRole('button', { name: /拍照\s*（未配置）/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /文字描述\s*（未配置）/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: '手动填写' })).toBeEnabled();
});

test('11. 扫码命中 → 填量 → 保存；扫码未命中 → 拍营养成分表 → 保存后再扫同一条码直接命中', async ({ page }) => {
  const barcodeCalls: string[] = [];
  await page.route('**/api/barcode**', async (route) => {
    const code = new URL(route.request().url()).searchParams.get('code')!;
    barcodeCalls.push(code);
    if (code === '6901939621257') {
      return route.fulfill({
        json: { found: true, product: { barcode: code, name: '可口可乐', brand: 'Coca cola', basis: 'per100ml', kcal: 43, proteinG: 0, carbsG: 10.6, fatG: 0, serving: { label: '1 罐（330 ml）', grams: 330 }, complete: true } },
      });
    }
    return route.fulfill({ json: { found: false } });
  });
  await page.route('**/api/estimate-food', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { configured: true, model: 'mock' } });
    expect(route.request().postDataJSON()).toMatchObject({ mode: 'label' });
    return route.fulfill({
      json: { label: { productName: '某燕麦饮', basis: 'per100ml', servingSize: null, liquid: true, energy: { value: 250, unit: 'kJ' }, proteinG: 1.5, carbsG: 9, fatG: 1.2 }, note: '请核对能量单位' },
    });
  });
  await openAt(page, '2026-10-14', '15:00');
  await setUpProfile(page);

  // 命中
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: /扫条码/ }).click();
  await page.getByRole('textbox', { name: '条码数字' }).fill('6901939621257');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.getByTestId('food-amount')).toContainText('Coca cola 可口可乐');
  await expect(page.getByRole('spinbutton', { name: '吃了多少毫升' })).toHaveValue('330');
  await expect(page.getByTestId('amount-preview')).toContainText('142 kcal');
  await page.getByRole('button', { name: '加入这一餐' }).click();
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('meal-row')).toContainText('可口可乐');
  await expect(page.getByTestId('diet-eaten')).toHaveText('142');

  // 未命中 → 营养成分表
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: /扫条码/ }).click();
  await page.getByRole('textbox', { name: '条码数字' }).fill('6900000000001');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.getByTestId('scan-message')).toContainText('这个条码没查到');
  await page.getByTestId('label-camera').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByTestId('label-form')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '商品名' })).toHaveValue('某燕麦饮');
  await expect(page.getByTestId('label-converted')).toContainText('每 100 ml：60 kcal'); // 250 kJ ÷ 4.184
  await page.getByRole('button', { name: '数值没问题，填吃了多少' }).click();
  await page.getByRole('spinbutton', { name: '吃了多少毫升' }).fill('250');
  await expect(page.getByTestId('amount-preview')).toContainText('150 kcal');
  await page.getByRole('button', { name: '加入这一餐' }).click();
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('diet-eaten')).toHaveText('292');

  // 再扫同一条码：个人食物库直接命中，不再查条码数据库
  const callsBefore = barcodeCalls.length;
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: /扫条码/ }).click();
  await page.getByRole('textbox', { name: '条码数字' }).fill('6900000000001');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.getByTestId('food-amount')).toContainText('某燕麦饮');
  await expect(page.getByTestId('food-amount')).toContainText('每 100 ml：60 kcal');
  expect(barcodeCalls.length).toBe(callsBefore);
});

test('12. 搜索「鸡胸」→ 选中 → 填 150 g → 保存', async ({ page }) => {
  await mockAi(page, 'not_configured');
  await openAt(page, '2026-10-14', '12:30');
  await setUpProfile(page);
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: /搜索食物/ }).click();
  await page.getByRole('searchbox', { name: '搜索食物' }).fill('鸡胸');
  const first = page.getByTestId('food-result').first();
  await expect(first).toContainText('鸡胸肉');
  await expect(first).toContainText('常用食材');
  await first.click();
  await page.getByRole('spinbutton', { name: '吃了多少克' }).fill('150');
  await expect(page.getByTestId('amount-preview')).toContainText('180 kcal');
  await page.getByRole('button', { name: '加入这一餐' }).click();
  await expect(page.getByRole('textbox', { name: '第 1 项名称' })).toHaveValue('鸡胸肉');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('diet-eaten')).toHaveText('180');
  await expect(page.getByTestId('diet-protein')).toHaveText('33.8 / 144 g');

  // 记过以后，再搜排在最前，标「我常吃」
  await page.getByRole('button', { name: '快捷搜索' }).click();
  await page.getByRole('searchbox', { name: '搜索食物' }).fill('jx');
  await expect(page.getByTestId('food-result').first()).toContainText('我常吃');
});

test('13. 复用昨天的午饭', async ({ page }) => {
  await mockAi(page, 'not_configured');
  await openAt(page, '2026-10-14', '12:00');
  await setUpProfile(page);

  // 补记昨天的午饭
  await page.goto('/diet/2026-10-13');
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: '手动填写' }).click();
  await page.getByRole('textbox', { name: '第 1 项名称' }).fill('鸡胸肉沙拉');
  await page.getByRole('spinbutton', { name: '第 1 项热量' }).fill('450');
  await page.getByRole('spinbutton', { name: '第 1 项蛋白质' }).fill('40');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('meal-row')).toContainText('鸡胸肉沙拉');

  // 今天复用
  await page.goto('/');
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: /复用/ }).click();
  const row = page.getByTestId('reuse-row').filter({ hasText: '鸡胸肉沙拉' });
  await expect(row).toContainText('10/13 周二 · 午餐');
  await row.click();
  await expect(page.getByRole('textbox', { name: '第 1 项名称' })).toHaveValue('鸡胸肉沙拉');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('ring-kcal-value')).toHaveText('450');
  await expect(page.getByTestId('ring-protein-value')).toHaveText('40');
  // 昨天那一餐还在
  await page.goto('/diet/2026-10-13');
  await expect(page.getByTestId('meal-row')).toHaveCount(1);
});

test('17. 导出 JSON → 清除数据 → 导入 → 数据完全一致', async ({ page }) => {
  await mockAi(page, 'not_configured');
  await openAt(page, '2026-09-21', '08:00');
  // 造一些数据：训练、体重、篮球、饮食
  await checkIn(page);
  await completeSlot(page, 'pogo');
  await finishSession(page, { minutes: 30, rpe: 5, soreness: 2 });
  await setUpProfile(page);
  await page.goto('/');
  await page.getByTestId('weight-edit').click();
  await page.getByRole('spinbutton', { name: '体重（kg）' }).fill('79.5');
  await page.getByRole('button', { name: '记录', exact: true }).click();
  await expect(page.getByTestId('weight-value')).toHaveText('79.5');
  // 记篮球的入口在今天页最下面的「篮球」卡片
  await page.getByRole('button', { name: '+ 记一笔' }).click();
  await page.getByRole('dialog', { name: '记一笔篮球' }).getByRole('radio', { name: '篮球 RPE 6', exact: true }).click();
  await page.getByRole('dialog', { name: '记一笔篮球' }).getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // 第二版的数据：一餐（同时进个人食物库）、喝水、手动睡眠、同步令牌
  await page.getByRole('button', { name: '记一餐' }).click();
  await page.getByRole('button', { name: '手动填写' }).click();
  await page.getByRole('textbox', { name: '第 1 项名称' }).fill('燕麦牛奶');
  await page.getByRole('spinbutton', { name: '第 1 项热量' }).fill('320');
  await page.getByRole('spinbutton', { name: '第 1 项蛋白质' }).fill('15');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('ring-kcal-value')).toHaveText('320');
  for (let i = 0; i < 2; i++) await page.getByTestId('water-card').getByRole('button', { name: '加一杯 250 ml' }).click();
  await expect(page.getByTestId('water-today')).toHaveText('500');
  await page.getByTestId('sleep-edit').click();
  await page.getByLabel('入睡时间').fill('23:15');
  await page.getByLabel('起床时间').fill('07:00');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByTestId('sleep-value')).toHaveText('7:45');
  await page.route('**/api/health-sync**', (route) => route.fulfill({ json: { days: [], lastReceivedAt: null } }));
  await page.goto('/settings');
  await page.getByLabel('同步令牌').fill('e2e-token-should-not-be-exported');
  await page.getByRole('button', { name: '保存令牌' }).click();
  await expect(page.getByTestId('sync-message')).toContainText('同步完成');

  const exportJson = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 JSON' }).click()]);
    const text = await readFile((await download.path())!, 'utf8');
    return { text, data: JSON.parse(text) as { exportedAt: number; tables: Record<string, unknown[]> } };
  };

  await page.goto('/settings');
  const before = await exportJson();
  expect(before.data.tables.sessions).toHaveLength(1);
  expect(before.data.tables.setLogs).toHaveLength(2);
  expect(before.data.tables.bodyWeights).toHaveLength(1);
  expect(before.data.tables.basketballLogs).toHaveLength(1);
  expect(before.data.tables.meals).toHaveLength(1);
  expect(before.data.tables.myFoods).toHaveLength(1);
  expect(before.data.tables.waterLogs).toHaveLength(2);
  expect(before.data.tables.healthDaily).toHaveLength(1);
  // 同步令牌不进备份
  expect(before.text).not.toContain('e2e-token-should-not-be-exported');

  await page.getByRole('button', { name: '清除全部数据' }).click();
  await page.getByRole('button', { name: '继续' }).click();
  await page.getByRole('button', { name: '确认清除' }).click();
  await expect(page.getByTestId('data-message')).toHaveText('已清除全部数据。');
  const empty = await exportJson();
  expect(empty.data.tables.sessions).toHaveLength(0);

  await page.getByTestId('import-file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(before.text) });
  await page.getByRole('button', { name: '覆盖并导入' }).click();
  await expect(page.getByTestId('data-message')).toHaveText('导入完成。');

  const after = await exportJson();
  expect(after.data.tables).toEqual(before.data.tables);
  await page.goto('/');
  await expect(page.getByTestId('weight-value')).toHaveText('79.5');
  await expect(page.getByTestId('water-today')).toHaveText('500');
  await expect(page.getByTestId('sleep-value')).toHaveText('7:45');
  await expect(page.getByTestId('ring-kcal-value')).toHaveText('320');
});
