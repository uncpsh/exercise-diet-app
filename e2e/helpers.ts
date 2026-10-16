import { expect, type Page } from '@playwright/test';

/** 把浏览器时钟固定到某天（Asia/Shanghai 本地时间）再打开页面；时间从这一刻起正常流动 */
export async function openAt(page: Page, date: string, time = '09:00', path = '/') {
  await page.clock.install({ time: new Date(`${date}T${time}:00+08:00`) });
  await page.goto(path);
}

/** 换一天（重新打开页面让「今天」重新计算） */
export async function jumpTo(page: Page, date: string, time = '09:00', path = '/') {
  await page.clock.setSystemTime(new Date(`${date}T${time}:00+08:00`));
  await page.goto(path);
}

/** 开始训练 → 问卷 → 热身 → 确认颜色 */
export async function checkIn(
  page: Page,
  o: { soreness?: number; sleepPoor?: boolean; sleepPrefilled?: boolean; pain?: boolean; feel?: '轻快' | '沉重'; color?: 'GREEN' | 'YELLOW' | 'RED' } = {},
) {
  await page.getByRole('button', { name: /^(开始训练|补记这天的训练)$/ }).click();
  await expect(page.getByRole('heading', { name: '开练前状态检查' })).toBeVisible();
  // 没有手表数据时睡眠不预填，要自己选
  if (!o.sleepPrefilled) await page.getByRole('radiogroup', { name: '昨晚睡眠' }).getByRole('radio', { name: o.sleepPoor ? '明显不足' : '接近平时' }).click();
  const soreness = o.soreness ?? 1;
  await page.getByRole('radio', { name: `腿部酸痛 ${soreness}`, exact: true }).click();
  if (o.pain) await page.getByRole('radiogroup', { name: '疼痛或跛行' }).getByRole('radio', { name: '有', exact: true }).click();
  await page.getByRole('button', { name: '下一步' }).click();
  const red = o.pain || soreness >= 7;
  if (!red) {
    await page.getByRole('button', { name: '热身完成' }).click();
    await page.getByRole('radiogroup', { name: '热身感受' }).getByRole('radio', { name: o.feel ?? '轻快' }).click();
  }
  if (o.color) await page.getByRole('radiogroup', { name: '今天的状态' }).getByRole('radio', { name: o.color }).click();
  await page.getByRole('button', { name: /开始训练|确认 RED/ }).click();
  await expect(page.getByRole('heading', { name: '开练前状态检查' })).toHaveCount(0);
}

export function slot(page: Page, slotId: string) {
  return page.getByTestId(`slot-${slotId}`);
}

/** 展开某个动作（已展开则不动） */
export async function openSlot(page: Page, slotId: string) {
  const header = slot(page, slotId).locator('button[aria-expanded]').first();
  if ((await header.getAttribute('aria-expanded')) !== 'true') await header.click();
  await expect(header).toHaveAttribute('aria-expanded', 'true');
}

async function dismissTimer(page: Page) {
  const timer = page.getByRole('timer');
  if (await timer.isVisible()) await timer.getByRole('button', { name: /^(跳过|好)$/ }).click();
}

/** 记录一个单元（一组 / 一侧 / 一次） */
export async function logUnit(page: Page, slotId: string, o: { weight?: number; time?: number } = {}) {
  await openSlot(page, slotId);
  const card = slot(page, slotId);
  const before = Number(await card.getAttribute('data-logged'));
  const active = card.getByTestId('active-unit');
  if (o.weight !== undefined) await active.getByRole('spinbutton', { name: /重量/ }).fill(String(o.weight));
  if (o.time !== undefined) await active.getByRole('spinbutton', { name: /冲刺计时/ }).fill(String(o.time));
  await active.getByRole('button', { name: /^完成/ }).click();
  await expect(card).toHaveAttribute('data-logged', String(before + 1));
}

/** 把一个动作的全部单元点完成；有 RPE 的力量动作在最后选末组 RPE */
export async function completeSlot(page: Page, slotId: string, o: { weight?: number; rpe?: number } = {}) {
  await openSlot(page, slotId);
  const card = slot(page, slotId);
  for (let i = 0; i < 40 && (await card.getAttribute('data-progress')) !== 'done'; i++) {
    await logUnit(page, slotId, i === 0 ? { weight: o.weight } : {});
    if ((await card.getAttribute('data-progress')) !== 'done') await dismissTimer(page);
  }
  await expect(card).toHaveAttribute('data-progress', 'done');
  if (o.rpe !== undefined) {
    const sheet = page.getByRole('dialog', { name: '末组 RPE' });
    await sheet.getByRole('radio', { name: `RPE ${o.rpe}` }).click();
    await expect(sheet).toHaveCount(0);
  }
  await dismissTimer(page);
}

export async function finishSession(page: Page, o: { minutes?: number; rpe?: number; soreness?: number } = {}) {
  await page.getByRole('button', { name: '结束训练' }).click();
  const sheet = page.getByRole('dialog', { name: '结束训练' });
  if (o.minutes !== undefined) await sheet.getByRole('spinbutton', { name: '训练时长（分钟）' }).fill(String(o.minutes));
  await sheet.getByRole('radio', { name: `session RPE ${o.rpe ?? 7}`, exact: true }).click();
  await sheet.getByRole('radio', { name: `结束时腿部酸痛 ${o.soreness ?? 3}`, exact: true }).click();
  await sheet.getByRole('button', { name: '保存' }).click();
}
