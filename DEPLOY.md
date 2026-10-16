# 部署说明（一步一步）

App 本身是网页（PWA），数据存在手机里。服务器上只有三个小函数：

| 网址 | 做什么 | 需要配置 |
|---|---|---|
| `/api/estimate-food` | AI 估算饮食、读营养成分表 | Anthropic API key（不配也能用，只是 AI 按钮显示「未配置」） |
| `/api/barcode` | 扫条码查商品营养 | 不需要（查的是 Open Food Facts 公开数据库） |
| `/api/health-sync` | 接收 iPhone 快捷指令发来的手表数据 | 同步令牌 + Upstash Redis（不用手表同步可以先不配） |

全部放在 Vercel 免费版上。从头做完大约 30–45 分钟，按顺序：

1. 把代码放到 GitHub（5 分钟）
2. 生成同步令牌（1 分钟）
3. 在 Vercel 部署（5 分钟）
4. 添加 Upstash 存储（5 分钟）
5. 部署后检查（5 分钟）
6. iPhone 添加到主屏幕、填令牌（5 分钟）
7. 搭快捷指令（15 分钟，见 [SHORTCUT.md](SHORTCUT.md)）
8. 按 [手机实测清单](docs/phone-checklist.md) 走一遍

---

## 0. 准备

- **GitHub 账号**：<https://github.com/>
- **Vercel 账号**：<https://vercel.com/>，用 GitHub 登录最方便
- **Anthropic API key**（选填）：<https://platform.claude.com/> → API Keys → Create Key，复制 `sk-ant-` 开头的那串。这是要花钱的 key，**不要发给别人、不要放进代码或截图**

---

## 1. 把代码放到 GitHub

代码已经在这台 Mac 的 `Exercise_diet_app` 文件夹里，并且已经有提交记录（不需要再 `git init`）。两种方法任选一种：

### 方法 A：用 GitHub Desktop（推荐，不用敲命令）

1. 下载安装 <https://desktop.github.com/>，用 GitHub 账号登录。
2. 菜单 **File → Add Local Repository** → 选 `Exercise_diet_app` 文件夹 → **Add Repository**。
3. 点右上角 **Publish repository**：名字填 `exercise-diet-app`，**勾上「Keep this code private」**（私有仓库），点 **Publish**。

### 方法 B：用终端

1. 在 GitHub 网页右上角 **+ → New repository**：名字 `exercise-diet-app`，选 **Private**，下面的 README / .gitignore / license **都不要勾**，点 **Create repository**。
2. 在终端进入项目文件夹，运行（把 `<你的用户名>` 换掉）：

   ```bash
   git remote add origin https://github.com/<你的用户名>/exercise-diet-app.git
   ```

   ```bash
   git push -u origin main
   ```

   第一次推送会让你输入用户名和密码：**密码要填 GitHub 的 Personal access token**（GitHub → Settings → Developer settings → Personal access tokens → Generate new token，勾选 `repo` 权限），不是登录密码。

> `.env.local`（放 key 的文件）在 `.gitignore` 里，不会被上传。仓库里没有任何 key 或令牌。

---

## 2. 生成同步令牌

手表同步用的「密码」。打开 Mac 的「终端」，运行：

```bash
openssl rand -hex 32
```

会输出 64 个字符，复制下来先存在「备忘录」里（后面要粘贴到 Vercel、App 和快捷指令三个地方）。**不要发给别人、不要截图分享**。

---

## 3. 在 Vercel 部署

1. 打开 <https://vercel.com/new> → 在列表里找到 `exercise-diet-app` → **Import**。
   （第一次用需要点「Adjust GitHub App Permissions」，允许 Vercel 读取这个仓库。）
2. **Framework Preset** 会自动显示 **Vite**，构建设置不用改（`vercel.json` 里已经写好）。
3. 展开 **Environment Variables**，逐个添加：

   | Name | Value | 说明 |
   |---|---|---|
   | `ANTHROPIC_API_KEY` | `sk-ant-...` | AI 估算用。没有可以先不填 |
   | `ANTHROPIC_MODEL` | `claude-opus-5-5` | 填了 key 就必填 |
   | `ANTHROPIC_EFFORT` | `low` | 选填 |
   | `OFF_CONTACT` | 你的邮箱 | 选填，扫条码时告诉 Open Food Facts 是谁在查 |
   | `SYNC_TOKEN` | 第 2 步的令牌 | 手表同步用 |

4. 点 **Deploy**，等 1–2 分钟。完成后会得到网址 `https://<项目名>.vercel.app`（下面都叫「你的域名」）。

---

## 4. 添加 Upstash Redis（手表同步的存储）

1. Vercel 里打开这个项目 → 顶部 **Storage** → **Create Database**。
2. 选 **Upstash**（Marketplace 里的「Upstash for Redis」）→ **Continue**。
3. 套餐选 **Free**，地区选离你近的（如 Tokyo / Singapore），名字随便填 → **Create**。
4. 创建完会问连接到哪个项目：选 `exercise-diet-app` → **Connect**。Vercel 会自动加上 `KV_REST_API_URL`、`KV_REST_API_TOKEN` 等环境变量，**不用手动填**。
5. **重新部署一次**让它生效：项目 → **Deployments** → 最上面那次右边的 **⋯** → **Redeploy**。

只存手表的四样数据（每天一条，90 天后自动删除），免费额度远远够用。

---

## 5. 部署后检查

先在电脑浏览器打开 `https://你的域名`，能看到「今天」页就说明网页部署好了。然后在终端逐条运行（把域名和令牌换成你的）：

**AI 估算**（没填 key 会显示 `"configured":false`，正常）：

```bash
curl https://你的域名/api/estimate-food
```

应该看到 `{"configured":true,"model":"claude-opus-5-5"}`。

**扫条码**：

```bash
curl "https://你的域名/api/barcode?code=6901939621257"
```

应该看到 `"found":true` 和商品名。

**手表同步**（令牌对）：

```bash
curl https://你的域名/api/health-sync -H "Authorization: Bearer 你的令牌"
```

应该看到 `{"days":[],"lastReceivedAt":null}`。

**手表同步**（令牌错，应该被拒绝）：

```bash
curl https://你的域名/api/health-sync -H "Authorization: Bearer wrong"
```

应该看到 `令牌不对`。

| 看到的 | 原因 |
|---|---|
| `服务器还没配置好：缺少 SYNC_TOKEN` | 第 3 步没加 `SYNC_TOKEN`，或者加了没 Redeploy |
| `服务器还没配置好：缺少 存储（Upstash Redis）` | 第 4 步没做完，或者没 Redeploy |
| `"configured":false` | 没填 `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL`，或者没 Redeploy |
| 网页打不开 / 404 | 等部署完成；在 Vercel 的 Deployments 里看最新一次是不是 Ready |

---

## 6. iPhone：添加到主屏幕、填令牌

1. 用 **Safari** 打开 `https://你的域名`（必须是 Safari，iOS 上其他浏览器不能安装 PWA）。
2. 点底部 **分享** 按钮（方框加向上箭头）→ 往下找到 **添加到主屏幕** → 名称保持「训练饮食」→ **添加**。
3. 从主屏幕图标打开（全屏、没有地址栏）。第一次打开时保持联网，等页面完全加载；之后断网也能用（AI 估算、扫码查询、手表同步需要联网）。
4. 打开 **设置 → 手表同步**：粘贴第 2 步的令牌 → **保存令牌** → **测试连接**，看到「连接成功」。
5. **设置 → 个人信息与目标** 填好，饮食和喝水目标才会出来。

关于数据：

- 数据只存在这台 iPhone 上「训练饮食」这个主屏幕 App 里（和在 Safari 里打开的网页是两份）。
- iOS 在存储紧张或很久不打开时可能清理网页数据。**建议每周在「设置 → 导出 JSON」备份一次**，存到「文件」App 或 iCloud。换手机时在新手机上「导入 JSON」。备份里不含同步令牌，新手机上要重新填。

---

## 7. 搭 iPhone 快捷指令

按 [SHORTCUT.md](SHORTCUT.md) 一步一步做（约 15 分钟）。做完后运行一次，回到 App 今天页，睡眠卡片角落应该显示「上次同步 hh:mm」。

## 8. 手机实测

按 [docs/phone-checklist.md](docs/phone-checklist.md) 在 iPhone 上点一遍。哪一条不对，把条目编号和截图发给我。

---

## 以后更新

- 代码有改动后推送到 GitHub（GitHub Desktop 里点 **Push origin**，或终端 `git push`），Vercel 会自动重新部署，1–2 分钟后生效。
- 手机上的 App 下次打开时自动更新；如果更新时正好在训练，进行中的训练会原样恢复。
- **改了 Vercel 的环境变量后必须 Redeploy 才生效。**

---

## 常见问题

| 现象 | 处理 |
|---|---|
| AI 按钮显示「未配置」 | Vercel 环境变量没设或没 Redeploy；用第 5 步的 curl 检查 |
| AI 估算超时 | 网络慢或模型慢；可以把 `ANTHROPIC_MODEL` 换成 `claude-haiku-5-5`，或直接手动记录 |
| 提示「API key 无效」 | key 填错或已删除，重新创建后更新环境变量并 Redeploy |
| 扫码查不到 | Open Food Facts 没收录这个商品；按提示拍营养成分表，保存后再扫同一条码就能直接查到 |
| 今天页一直「今日未同步」 | 见 SHORTCUT.md 常见问题；先在 App「设置 → 手表同步」点「测试连接」 |
| 测试连接提示「服务器还没配置好」 | Vercel 没设 `SYNC_TOKEN` 或没连 Upstash，或改完没 Redeploy |
| 休息计时结束没有声音 | iPhone 静音键打开时网页不能出声；iOS Safari 不支持网页震动，以屏幕提示为准 |
| 训练中屏幕自动熄灭 | iOS 16.4 以上支持「屏幕常亮」；更老的系统会忽略这个功能 |

---

## 附：在电脑上运行和测试（开发用）

需要 Node.js ≥ 22.22。

```bash
npm install
```

```bash
npm run dev
```

浏览器打开终端里显示的地址（默认 <http://localhost:5173>）。

单元测试：

```bash
npm test
```

端到端测试（第一次先安装浏览器）：

```bash
npx playwright install chromium webkit
```

```bash
npm run test:e2e
```

（单元测试 215 个 + 端到端 20 个：SPEC 第 11 节的 1–17，加上「未配置 AI」「PWA 可安装」「离线可用」3 个附加检查；AI、扫码、同步全部用 mock，不花钱。）

### 在本地试真实的 AI、扫码和同步

1. 复制环境变量模板：

   ```bash
   cp .env.example .env.local
   ```

   在 `.env.local` 里填 `ANTHROPIC_API_KEY`、`ANTHROPIC_MODEL`，以及随便一串 `SYNC_TOKEN`。`.env.local` 不会提交；Vite 只把 `VITE_` 开头的变量给前端，所以 key 和令牌不会进前端代码。本地没配 Upstash 时，同步数据存在开发服务器内存里（重启就没了）。

2. `npm run dev` 启动后（本地开发时 `/api/*` 由 `vite.config.ts` 里的中间件转给同一份服务器代码）：

   ```bash
   curl http://localhost:5173/api/estimate-food
   ```

   ```bash
   curl "http://localhost:5173/api/barcode?code=6901939621257"
   ```

   ```bash
   curl -X POST http://localhost:5173/api/estimate-food -H 'content-type: application/json' -d '{"text":"一份宫保鸡丁盖饭 + 一杯无糖豆浆"}'
   ```

   最后一条会真实调用 API（花一点点钱）。用 curl 模拟快捷指令同步见 SHORTCUT.md 末尾。

3. 想在手机上试：`npm run dev -- --host`，手机和电脑连同一个 Wi-Fi，打开终端里显示的局域网地址。

模型说明：

- `ANTHROPIC_MODEL` 按需求不写死在代码里。推荐 `claude-opus-5-5`（支持图片，最准）；想更快更省用 `claude-haiku-5-5`。
- `ANTHROPIC_EFFORT` 默认 `low`：前端 15 秒超时，估算一餐不需要深度思考。用不支持 effort 参数的旧模型时填 `none`。
- 使用 `claude-opus-5-5`、`claude-opus-5`、`claude-sonnet-5-5`、`claude-fable-5-1` 时，代码会自动开启服务端拒答兜底（`fallbacks: "default"`）：万一某次请求被安全分类器误拒，会自动换模型重试一次。
- 费用粗估（按 2026-10 价格）：一次拍照估算约 2–3 千输入 token + 1 千以内输出 token，`claude-opus-5-5` 约 0.02–0.03 美元/次，`claude-haiku-5-5` 不到 0.001 美元/次。
