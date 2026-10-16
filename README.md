# 训练 + 饮食

篮球专项训练计划（2026-09-21 → 11-01）的执行工具 + 跟着训练走的饮食目标。手机优先的 PWA，数据存在本机，离线可用；只有 AI 估算、扫码查询和手表同步需要联网。

- 需求：[SPEC.md](SPEC.md)，计划原件：[plan.pdf](plan.pdf)
- 部署和 iPhone 安装：[DEPLOY.md](DEPLOY.md)
- iPhone 快捷指令（Apple Watch 数据同步）：[SHORTCUT.md](SHORTCUT.md)
- 手机实测清单：[docs/phone-checklist.md](docs/phone-checklist.md)
- 数据模型：[docs/data-model.md](docs/data-model.md)；计划逐周展开表：[docs/program-review.md](docs/program-review.md)
- 做过的决定和假设：[docs/decisions.md](docs/decisions.md)

## 常用命令

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npm run build
```

## 目录

| 路径 | 内容 |
|---|---|
| `src/data/program.json` | 训练计划（数据驱动，可在设置里导入别的计划） |
| `src/schema/` | 计划和用户数据的 zod schema、计划校验 |
| `src/domain/` | 全部规则的纯函数：日期映射、处方调整、进阶、跳跃、负荷、篮球联动、饮食目标、喝水、睡眠和手表数据 |
| `src/db/` | Dexie（IndexedDB）读写、导出 / 导入 |
| `src/pages/`、`src/components/` | 界面 |
| `api/estimate-food.ts` | Vercel 函数：调用 Claude 估算饮食（key 只在服务器） |
| `api/barcode.ts` | Vercel 函数：代理 Open Food Facts 查条码 |
| `api/health-sync.ts` | Vercel 函数：接收快捷指令发来的健康数据（令牌鉴权，存 Upstash Redis 90 天），App 拉取 |
| `scripts/health-sample.ts` | 生成一份模拟的快捷指令数据，配合 curl 测试同步 |
| `e2e/` | Playwright 端到端测试（iPhone 视口、固定日期、AI mock） |
