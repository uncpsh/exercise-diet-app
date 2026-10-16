/** PWA：可安装（manifest + service worker），离线时训练记录照常可用 */
import { expect, test } from '@playwright/test';
import { checkIn, completeSlot, openAt } from './helpers';

test('附加：PWA 可安装，没有 installability 错误，manifest 字段齐全', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors')) as { installabilityErrors: unknown[] };
  expect(installabilityErrors).toEqual([]);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: '训练 + 饮食', short_name: '训练饮食', display: 'standalone', start_url: '/', lang: 'zh-CN' });
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png');
});

test('附加：离线，断网后重新打开 App，照常开始训练并记录', async ({ page, context }) => {
  await openAt(page, '2026-09-21', '08:00');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // 等 service worker 接管页面后再断网
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('day-line')).toHaveText('W1 · 周一 · A 日 · 高负荷');
  await checkIn(page);
  await completeSlot(page, 'pogo');
  await page.goto('/plan');
  await expect(page.locator('[data-date="2026-09-21"]')).toHaveAttribute('data-status', 'in_progress');
  await context.setOffline(false);
});
