# 数据模型（阶段一）

## 文件

| 文件 | 内容 |
|---|---|
| `src/data/program.json` | plan.pdf 转成的计划数据（6 页全部内容） |
| `src/schema/program.ts` | 计划的 zod schema + TS 类型 |
| `src/schema/validateProgram.ts` | 跨字段检查（引用、日期连续、替换规则齐全等）；导入新计划也走这里 |
| `src/schema/userData.ts` | 用户数据表的 zod schema + TS 类型、导出 / 导入文件格式 |
| `src/db/db.ts` | Dexie 表和索引 |
| `src/data/defaultSettings.ts` | 首次启动的默认设置（饮食系数等） |
| `src/domain/program.ts` | 把按周覆盖合并进基础版、按计划算跳跃数 |
| `src/lib/date.ts` | 本地日历日工具，`todayLocal()` 是唯一读系统时钟的地方 |
| `docs/program-review.md` | 由 program.json 自动生成的逐周处方表，用来和 PDF 对照（`npm run review:program`） |

## 计划（program.json）

```
Program
├─ startDate / endDate / gameDate、全程要点 notes
├─ weeks[]          W1–W6：周一日期、用哪套日程（regular / gameWeek）
├─ schedules        regular: 一 A 二 B 三 C 四 REST 五 D 六 E 日 REST
│                   gameWeek: 一 T1 二 T2 三 REST 四 T4 五 T5 六 REST 日 GAME
├─ days             A–E、T1/T2/T4/T5、REST、GAME
│   └─ loadType、预计时长、热身步骤、slots[]（按计划顺序）、结束、当日要点
│       └─ slot：exerciseId、priority(main/accessory)、enabled、alternatives、prescription（W1 基础版）
├─ exercises        动作库：type、bodyRegion、perSide、isBodyweight、autoProgress、
│                   jumpContacts、requiresPartner、requiresEquipment、tags
├─ weekOverrides[]  { weeks, dayId, slotId, enabled?, name?, prescription 补丁 }
└─ rules            跳跃预算、颜色判断、YELLOW/RED 调整、开关与替换、进阶、冲刺停止、篮球联动
```

- **处方**：`sets`、`reps`（可为区间）、`repUnit`、`distanceM`、`segmentsM`（如 5+3 m）、`durationMin`、`holdSec`、`parts`（控球 8 分钟 → 投篮 10 分钟）、`intensity { rpe?, percent?, text? }`、`restSec`（区间，计时器用下限）、`repRestSec`（组内每次之间）、`restNote`、`note`。JSON 里区间写 `3` 或 `[6, 8]`。
- **按周覆盖**：补丁里写了的字段整体替换，没写的沿用 W1 基础版。W1 不做、之后才做的项目（20 m 加速、信号反应 COD、单脚起跳、RSA）在基础版里 `enabled: false`，由覆盖开启。每个（周, 天, 槽位）最多一条覆盖，校验器会检查。
- **jumpContacts**：每完成 1 次（分侧动作为每侧 1 次）计入的独立跳跃数。二次起跳每「对」= 2。按此计算每周计划跳跃数正好是 58 / 62 / 58 / 58 / 46（W6 为 15，只显示累计），测试里有断言。
- **阶段二的处方生成顺序**（计划）：基础版 → 按周覆盖 → 开关替换（无六角杠 / 无同伴）→ 时间不够删 accessory → 状态颜色调整。

## 用户数据表（Dexie）

| 表 | 主键 | 索引 | 说明 |
|---|---|---|---|
| sessions | id | date, status, [programId+week] | 一次训练；含开关、颜色、改色历史、跳过 / 提前结束的槽位、恢复位置（stage + cursor + 休息计时器） |
| setLogs | id | sessionId, exerciseId, date | 每组；记实际动作 id、当时的颜色和目标次数快照 |
| basketballLogs | id | date, endedAt | 计划外篮球；endedAt 用于「前 24 小时」 |
| readinessLogs | id | date, sessionId | 问卷、初步 / 建议 / 最终颜色 |
| bodyWeights | date | — | 每天一条，再记覆盖 |
| meals | id | date, updatedAt | 食物条目、来源、收藏、缩略图 data URL |
| settings | 'singleton' | — | 个人信息、饮食系数、每个动作的加重步长、缩略图开关 |
| dayMoves | id | fromDate, toDate, [programId+week] | 手动挪训练日 |
| programs | id | — | 以后导入的计划（内置计划直接读 JSON） |

约定：`date` 一律是本地日历日 `YYYY-MM-DD`；时间点是 epoch 毫秒；能由记录推导的不存（进阶建议、跳跃累计、每周负荷、session 负荷 = 分钟 × sRPE）。导出文件 = 各表原样快照（`BackupSchema`），导入时逐条校验。

## 相对 SPEC 的补充

- `bodyRegion` 多了 `core`：死虫式、Pallof、侧桥、单侧负重行走。不自动加重；状态 YELLOW 时按力量规则减组。
- 动作多了 `autoProgress`（自动给建议重量）、`tags`（rsa / scrimmage，供 YELLOW 和周五全场规则引用）、`weightNote`（「填单只哑铃重量」）。
- 槽位多了 `alternatives`：「引体向上 / 高位下拉」二选一，各自独立记历史。
- sessions 不存「负荷」（按设计原则 3 实时算）；状态多了 `rested`（RED 选休息）和 `planned`（训练前在今天页改了开关 / 删了跳跃，还没开始）；多了 `stage / cursor / restTimer` 用于刷新后恢复，`slotChoices` 记二选一和「少一组」。
- setLogs 多了 `targetSets` / `targetReps`：记录当时的处方快照，用来判断上次是否达标。
- 新表 `dayMoves`（挪训练日）和 `programs`（以后导入计划）。
- 食物条目多了 `servings`（份量倍数），改份量时营养数值按比例缩放。
