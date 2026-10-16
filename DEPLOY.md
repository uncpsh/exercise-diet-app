# 部署说明

App 是纯前端 PWA（数据存在手机浏览器的 IndexedDB 里）。服务器上只有三个小函数：AI 估算饮食 `/api/estimate-food`、扫条码查询 `/api/barcode`、手表数据同步 `/api/health-sync`（外加一个 Upstash Redis 存同步来的健康数据）。部署到 Vercel 免费版就够用。

## 0. 准备

- GitHub 账号、Vercel 账号（可以用 GitHub 登录）
- Anthropic API key：在 <https://platform.claude.com/> 创建（不配置也能用，只是 AI 按钮会显示「未配置」，其他功能全部正常）
- 本机 Node.js ≥ 22.22

## 1. 本地运行和测试

```bash
npm install
```

```bash
npm run dev
```

浏览器打开终端里显示的地址（默认 <http://localhost:5173>）。

```bash
npm test
```

第一次跑端到端测试前，先安装浏览器：

```bash
npx playwright install chromium webkit
```

```bash
npm run test:e2e
```

（单元测试 215 个 + 端到端 20 个，包括 SPEC 列出的训练、饮食、喝水、睡眠同步流程和 PWA 可安装 / 离线检查；AI、扫码、同步全部用 mock，不花钱。）

## 2. 用真实 key 在本地试 AI 估算

1. 复制环境变量模板，填上 key：

   ```bash
   cp .env.example .env.local
   ```

   `.env.local` 里：

   ```
   ANTHROPIC_API_KEY=sk-ant-...
   ANTHROPIC_MODEL=claude-opus-5-5
   ANTHROPIC_EFFORT=low
   ```

   `.env.local` 已在 `.gitignore` 里，不会提交；Vite 只把 `VITE_` 开头的变量给前端，所以 key 不会进前端代码。

2. 启动开发服务器（本地开发时 `/api/estimate-food` 由 `vite.config.ts` 里的中间件转给同一份服务器代码处理）：

   ```bash
   npm run dev
   ```

3. 先确认配置生效（应返回 `"configured":true`；如果终端里显示的端口不是 5173，把命令里的端口换掉）：

   ```bash
   curl http://localhost:5173/api/estimate-food
   ```

4. 试一下扫条码查询（Open Food Facts 公开数据库，不需要 key，不花钱）：

   ```bash
   curl "http://localhost:5173/api/barcode?code=6901939621257"
   ```

   注意 Open Food Facts 的数据是网友填写的，个别商品数值可能不准，App 里每次都会显示数值让你核对。

5. 用文字试一次 AI 估算（会真实调用 API）：

   ```bash
   curl -X POST http://localhost:5173/api/estimate-food -H 'content-type: application/json' -d '{"text":"一份宫保鸡丁盖饭 + 一杯无糖豆浆"}'
   ```

6. 在浏览器里：饮食 → 记一餐 → 拍照 / 相册 / 文字描述 / 营养成分表。想在手机上试，用 `npm run dev -- --host`，手机和电脑连同一个 Wi-Fi，打开终端里显示的局域网地址。

模型说明：

- `ANTHROPIC_MODEL` 必填（按需求不写死在代码里）。推荐 `claude-opus-5-5`（支持图片输入，最准）；想更快更省可以用 `claude-haiku-5-5`。
- `ANTHROPIC_EFFORT` 选填，默认 `low`：前端 15 秒超时，估算一餐不需要深度思考。用不支持 effort 参数的旧模型时填 `none`。
- 使用 `claude-opus-5-5`、`claude-opus-5`、`claude-sonnet-5-5`、`claude-fable-5-1` 时，代码会自动开启服务端拒答兜底（`fallbacks: "default"`）：万一某次请求被安全分类器误拒，会自动换模型重试一次。其他模型不发这个参数。
- 费用粗估（按 2026-10 价格）：一次拍照估算约 2–3 千输入 token + 1 千以内输出 token，`claude-opus-5-5` 约 0.02–0.03 美元/次，`claude-haiku-5-5` 不到 0.001 美元/次。

## 3. 部署到 Vercel

### 3.1 把代码放到 GitHub

```bash
git init
```

```bash
git add -A
```

```bash
git commit -m "训练 + 饮食 App 第一版"
```

在 GitHub 新建一个私有仓库（比如 `exercise-diet-app`），然后：

```bash
git remote add origin git@github.com:<你的用户名>/exercise-diet-app.git
```

```bash
git push -u origin main
```

### 3.2 在 Vercel 导入

1. <https://vercel.com/new> → Import 刚才的仓库。
2. Framework Preset 会自动识别为 **Vite**（`vercel.json` 里也写好了：构建命令 `npm run build`，输出目录 `dist`）。
3. 展开 **Environment Variables**，添加：

   | Name | Value | 说明 |
   |---|---|---|
   | `ANTHROPIC_API_KEY` | `sk-ant-...` | 必填，只在服务器函数里使用 |
   | `ANTHROPIC_MODEL` | `claude-opus-5-5` | 必填 |
   | `ANTHROPIC_EFFORT` | `low` | 选填 |
   | `OFF_CONTACT` | 你的邮箱 | 选填。扫条码查的是 Open Food Facts 公开数据库（不需要 key），它建议在请求里带上联系方式 |
   | `SYNC_TOKEN` | 一串长随机字符 | 手表同步用，见下面 3.3。不用手表同步可以先不填 |

4. 点 **Deploy**。完成后得到 `https://<项目名>.vercel.app`。
5. 打开 `https://<项目名>.vercel.app/api/estimate-food`，看到 `{"configured":true,"model":"claude-opus-5-5"}` 就说明 AI 已配置。

注意：

- **改了环境变量后要重新部署才生效**（Deployments → 最新一次 → ⋯ → Redeploy）。
- 之后每次 `git push`，Vercel 会自动重新部署。手机上的 App 下次打开时自动更新；如果更新时正好在训练，进行中的训练会原样恢复。
- 也可以用命令行部署：`npm i -g vercel` → `vercel` → `vercel env add ANTHROPIC_API_KEY production` → `vercel --prod`。

### 3.3 手表同步（睡眠、步数、静息心率、HRV）

iPhone 快捷指令把健康数据发到 `/api/health-sync`，服务器存进 Upstash Redis，App 打开时拉取。不用手表同步的话这一节可以跳过，App 其他功能不受影响（睡眠可以手动填）。

1. **生成令牌**：在 Mac 的「终端」里运行，复制输出的那一串（64 个字符）：

   ```bash
   openssl rand -hex 32
   ```

   这个令牌相当于同步的密码：**不要发给别人、不要放进代码或截图里**。它只出现在三个地方：Vercel 环境变量、iPhone 快捷指令、App 设置页。

2. **添加存储**：Vercel 项目页 → **Storage** → **Create Database** → 选 **Upstash**（Marketplace 里的 Upstash for Redis）→ 免费套餐（Free）→ 地区选离你近的（如 Tokyo / Singapore）→ 创建后 **Connect** 到这个项目。Vercel 会自动加上 `KV_REST_API_URL`、`KV_REST_API_TOKEN` 等环境变量，不用手动填。
   - 只存健康数据（每天一条，90 天后自动删除），免费额度远远够用。

3. **添加令牌**：项目 → Settings → Environment Variables → 添加 `SYNC_TOKEN`，值填第 1 步的令牌。

4. **重新部署**：Deployments → 最新一次 → ⋯ → **Redeploy**。

5. **检查**（把令牌和域名换成你的）：

   ```bash
   curl https://<项目名>.vercel.app/api/health-sync -H "Authorization: Bearer <令牌>"
   ```

   返回 `{"days":[],"lastReceivedAt":null}` 就配置好了。令牌不对会返回 401；返回「服务器还没配置好」说明第 2 或第 3 步没生效（记得 Redeploy）。

6. **App 里填令牌**：打开 App → 设置 → 手表同步 → 粘贴令牌 → 「保存令牌」→「测试连接」。

7. **设置 iPhone 快捷指令**：按 [SHORTCUT.md](SHORTCUT.md) 一步一步做（约 15 分钟）。

本地开发时：在 `.env.local` 里加一行 `SYNC_TOKEN=...`（随便一串即可）；本地没配 Upstash 时，数据存在开发服务器的内存里，重启就没了。用 curl 模拟快捷指令发数据的方法见 SHORTCUT.md 末尾。

## 4. 在 iPhone 上添加到主屏幕

1. 用 **Safari** 打开 `https://<项目名>.vercel.app`（必须是 Safari，其他浏览器在 iOS 上不能安装 PWA）。
2. 点底部的 **分享** 按钮（方框加向上箭头）。
3. 往下找到 **添加到主屏幕**，名称保持「训练饮食」，点 **添加**。
4. 之后从主屏幕图标打开：全屏显示，没有地址栏。
5. 第一次添加后，联网状态下打开一次，等页面完全加载；之后断网也能打开、记训练、记饮食（只有 AI 估算需要联网）。

关于数据：

- 数据只存在这台 iPhone 上「训练饮食」这个主屏幕 App 自己的存储里（和 Safari 里打开的网页是两份）。
- iOS 在存储紧张或长时间不打开时可能清理网页数据。**建议每周在「设置 → 导出 JSON」备份一次**，文件存到「文件」App 或 iCloud。换手机时在新手机上「导入 JSON」即可。

## 5. 常见问题

| 现象 | 处理 |
|---|---|
| AI 按钮显示「未配置」 | Vercel 环境变量没设或没重新部署；打开 `/api/estimate-food` 检查 |
| AI 估算超时 | 网络慢或模型太慢；可以把 `ANTHROPIC_MODEL` 换成 `claude-haiku-5-5`，或直接手动记录 |
| 提示「API key 无效」 | key 填错或已删除，重新创建后更新环境变量并 Redeploy |
| 休息计时结束没有声音 | iPhone 静音键打开时网页不能出声；震动在 iOS Safari 上不支持（网页限制），以屏幕提示为准 |
| 屏幕训练中自动熄灭 | iOS 16.4 以上支持「屏幕常亮」；更老的系统会忽略这个功能 |
| 今天页一直「今日未同步」 | 见 SHORTCUT.md 常见问题；先在 App「设置 → 手表同步」点「测试连接」 |
| 测试连接提示「服务器还没配置好」 | Vercel 没设 `SYNC_TOKEN` 或没连 Upstash，或改完没 Redeploy |
