import { defineConfig, devices } from '@playwright/test';

const PORT = 4318;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: 'Asia/Shanghai',
    locale: 'zh-CN',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'iPhone 13', use: { ...devices['iPhone 13'] }, testIgnore: /pwa\.spec\.ts/ },
    // PWA 可安装性用 Chromium 的 DevTools 协议检查；离线测试需要放开 service worker
    { name: 'PWA (Chromium)', use: { ...devices['Pixel 7'], serviceWorkers: 'allow' }, testMatch: /pwa\.spec\.ts/ },
  ],
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
