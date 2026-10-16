/**
 * 用户数据表（IndexedDB / Dexie）的 schema。
 *
 * 约定：
 * - `date` 一律是设备本地日历日 'YYYY-MM-DD'（见 lib/date.ts），不存 UTC 日期。
 * - 时间点（startedAt、loggedAt…）一律是 epoch 毫秒，只用来算时长和排序。
 * - 可以由记录推导的东西不存：进阶建议、跳跃累计、每周负荷、session 负荷（= 分钟 × sRPE）都实时计算。
 * - 导出 JSON 就是这些表的原样快照；导入时用这里的 zod schema 逐条校验。
 * - 第二版（数据库 version 2）新增：myFoods、waterLogs、healthDaily 三张表；食物条目加克数和来源；
 *   状态检查加睡眠预填和手表提示；设置加喝水参数和同步令牌。旧数据在升级时自动补默认值。
 */
import { z } from 'zod';
import { IsoDateSchema, LoadTypeSchema, ReadinessColorSchema } from './program';

const Id = z.string().min(1);
const Timestamp = z.number().int().nonnegative();
const Score0to10 = z.number().int().min(0).max(10);
const Kg = z.number().positive();

export const SideSchema = z.enum(['L', 'R', 'none']);
export type Side = z.output<typeof SideSchema>;

// ---------- sessions：一次训练（或一个被替换 / 休息掉的训练日） ----------

export const SessionStatusSchema = z.enum([
  'planned', // 还没开始，只是在今天页预先设了开关 / 删了跳跃
  'in_progress', // 进行中
  'completed', // 完成
  'partial', // 部分完成（结束时还有动作没做）
  'replaced_by_basketball', // 被篮球替换
  'rested', // RED 选择休息：当天记为休息，不算未完成
]);
export type SessionStatus = z.output<typeof SessionStatusSchema>;

/** 训练流程走到哪一步，刷新后从这里恢复 */
export const SessionStageSchema = z.enum(['checkin', 'warmup', 'training', 'finishing', 'done']);

export const SlotStateSchema = z.strictObject({
  state: z.enum([
    'skipped', // 我主动跳过（不是失败）
    'ended_early', // 落地 / 制动失控、冲刺变慢后结束该项
    'removed', // 篮球跳跃多时一键删除的 plyo
  ]),
  reason: z.string().nullable(),
  at: Timestamp,
});

export const SessionSchema = z.strictObject({
  id: Id,
  /** 这节课计入的日期（补记时为那一天） */
  date: IsoDateSchema,
  programId: Id,
  week: z.number().int().min(1),
  /** 实际练的训练日；挪训练日时不同于原日程 */
  dayId: Id,
  /** 当前（结束后即最终）状态颜色；问卷完成前为 null */
  readiness: ReadinessColorSchema.nullable(),
  readinessLogId: Id.nullable(),
  /** RED 时选了哪个替换选项（rules.adjustments.red.options[].id） */
  redOptionId: z.string().nullable(),
  /** 开关状态，key 为 rules.toggles[].id（noHexBar / noPartner / timeShort） */
  toggles: z.record(z.string(), z.boolean()),
  /** 每个槽位的选择：二选一动作选了哪个；减重建议时选了「少一组」 */
  slotChoices: z.record(z.string(), z.strictObject({ exerciseId: z.string().optional(), dropSet: z.boolean().optional() })),
  /** 训练中改颜色的历史；已完成的组各自记着当时的颜色，不受影响 */
  colorChanges: z.array(z.strictObject({ at: Timestamp, from: ReadinessColorSchema, to: ReadinessColorSchema })),
  /** key 为 slotId；没有记录的槽位 = 正常（待做 / 已做） */
  slotStates: z.record(z.string(), SlotStateSchema),
  stage: SessionStageSchema,
  /** 恢复位置 */
  cursor: z.strictObject({ slotId: z.string(), setIndex: z.number().int().min(0), side: SideSchema }).nullable(),
  /** 组间休息计时（基于时间戳，锁屏回来仍准确） */
  restTimer: z.strictObject({ slotId: z.string(), startedAt: Timestamp, endsAt: Timestamp }).nullable(),
  startedAt: Timestamp.nullable(),
  endedAt: Timestamp.nullable(),
  /** 结束时填写，默认 = 结束 − 开始 */
  durationMin: z.number().nonnegative().nullable(),
  sessionRpe: Score0to10.nullable(),
  legSoreness: Score0to10.nullable(),
  status: SessionStatusSchema,
  /** status = replaced_by_basketball 时指向那条篮球记录 */
  basketballLogId: Id.nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Session = z.output<typeof SessionSchema>;

// ---------- setLogs：每一组 ----------

export const SetLogSchema = z.strictObject({
  id: Id,
  sessionId: Id,
  /** 冗余 session.date，方便按日期 / 按周查询 */
  date: IsoDateSchema,
  slotId: z.string(),
  /** 实际做的动作（替换后 / 二选一后的 id），进阶和进度图按它追踪 */
  exerciseId: Id,
  setIndex: z.number().int().min(0),
  side: SideSchema,
  weightKg: z.number().nonnegative().nullable(),
  reps: z.number().int().nonnegative().nullable(),
  /** 计时项的实际时长（秒）：侧桥保持时间，或单车 / 技术 / 活动度的实际分钟 × 60 */
  durationSec: z.number().nonnegative().nullable(),
  /** 冲刺计时（秒），选填 */
  sprintTimeSec: z.number().positive().nullable(),
  /** 力量末组 RPE（6–10），其他组为 null */
  rpe: z.number().min(1).max(10).nullable(),
  completed: z.boolean(),
  /** 记这一组时生效的颜色（训练中改色后用来区分） */
  readiness: ReadinessColorSchema,
  /** 记这一组时的处方快照（组数、目标次数），用于判断上次是否达标 */
  targetSets: z.number().int().min(1).nullable(),
  targetReps: z.strictObject({ min: z.number(), max: z.number() }).nullable(),
  loggedAt: Timestamp,
});
export type SetLog = z.output<typeof SetLogSchema>;

// ---------- basketballLogs ----------

export const BasketballLogSchema = z.strictObject({
  id: Id,
  date: IsoDateSchema,
  /** rules.basketball.types[].id：team_practice / game / pickup */
  type: z.string(),
  durationMin: z.number().positive(),
  rpe: Score0to10,
  intenseFullCourt: z.boolean(),
  /** 大约结束的时间点，用于「前 24 小时内有篮球」；默认 = 记录时刻 */
  endedAt: Timestamp,
  note: z.string().nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type BasketballLog = z.output<typeof BasketballLogSchema>;

// ---------- readinessLogs：开练前状态检查 ----------

export const ReadinessLogSchema = z.strictObject({
  id: Id,
  date: IsoDateSchema,
  sessionId: Id.nullable(),
  sleep: z.enum(['normal', 'poor']),
  soreness: Score0to10,
  painOrLimp: z.boolean(),
  illOrSevereFatigue: z.boolean(),
  /** 热身后才填 */
  warmupFeel: z.enum(['light', 'heavy']).nullable(),
  /** App 按同步的睡眠数据预填的睡眠判断；没有昨晚数据时为 null（我手选） */
  sleepPrefill: z.enum(['normal', 'poor']).nullable(),
  /** 预填依据：昨晚实际睡眠分钟数 */
  sleepMinutes: z.number().int().nonnegative().nullable(),
  /** 手表提示（HRV 偏低 / 静息心率偏高）；数据不足或正常时为 null。ignored = 我选择忽略，不计入 YELLOW */
  watchAlert: z.strictObject({ reasons: z.array(z.string()).min(1), ignored: z.boolean() }).nullable(),
  /** 问卷后的初步颜色 */
  preliminaryColor: ReadinessColorSchema,
  /** 热身后的建议颜色 */
  suggestedColor: ReadinessColorSchema.nullable(),
  /** 我最终选的颜色 */
  finalColor: ReadinessColorSchema.nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type ReadinessLog = z.output<typeof ReadinessLogSchema>;

// ---------- bodyWeights：每天一条，再记覆盖 ----------

export const BodyWeightSchema = z.strictObject({
  date: IsoDateSchema,
  weightKg: Kg,
  updatedAt: Timestamp,
});
export type BodyWeight = z.output<typeof BodyWeightSchema>;

// ---------- meals ----------

/** 一条食物是怎么记进来的 */
export const FoodSourceSchema = z.enum([
  'photo', // 拍照 AI 估算
  'text', // 文字描述 AI 估算
  'barcode', // 扫条码查到
  'label', // 拍营养成分表
  'search', // 搜索：个人食物库 / 内置食材表
  'reuse', // 复用以前的餐
  'manual', // 手动填写
]);
export type FoodSource = z.output<typeof FoodSourceSchema>;

export const FoodItemSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  /** 份量描述，如「1 碗（约 300 g）」 */
  portion: z.string(),
  /** 相对 portion 的倍数；改份量时营养数值按比例缩放 */
  servings: z.number().positive(),
  /** 当前 servings 下的克数（饮料为毫升）；AI 估算的、扫码 / 搜索时填的；不知道时为 null */
  grams: z.number().nonnegative().nullable(),
  /** 以下均为当前 servings 下的总量 */
  kcal: z.number().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  /** AI 给的置信度；其他来源为 null */
  confidence: z.enum(['high', 'medium', 'low']).nullable(),
  source: FoodSourceSchema,
  /** 对应个人食物库里的哪一条（保存时自动存入 / 合并） */
  myFoodId: Id.nullable(),
});
export type FoodItem = z.output<typeof FoodItemSchema>;

export const MealSchema = z.strictObject({
  id: Id,
  date: IsoDateSchema,
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  items: z.array(FoodItemSchema).min(1),
  /** 这一餐从哪种方式开始记的（每条食物另有自己的 source） */
  source: FoodSourceSchema,
  isFavorite: z.boolean(),
  /** 小缩略图 data URL（JPEG）；设置里关掉则为 null。原图不保存 */
  thumbnail: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Meal = z.output<typeof MealSchema>;

// ---------- settings（单行，id 固定为 'singleton'） ----------

export const ProfileSchema = z.strictObject({
  sex: z.enum(['male', 'female']),
  age: z.number().int().min(10).max(100),
  heightCm: z.number().positive(),
  weightKg: Kg,
  goal: z.enum(['maintain', 'bulk', 'cut']),
});
export type Profile = z.output<typeof ProfileSchema>;

export const SettingsSchema = z.strictObject({
  id: z.literal('singleton'),
  activeProgramId: Id,
  /** 第一次打开饮食功能前为 null */
  profile: ProfileSchema.nullable(),
  diet: z.strictObject({
    loadFactors: z.record(LoadTypeSchema, z.number().positive()),
    goalFactors: z.record(ProfileSchema.shape.goal, z.number().positive()),
    proteinPerKg: z.number().positive(),
    /** 体重取最近 N 天平均 */
    weightAvgDays: z.number().int().min(1),
  }),
  /** 喝水参数（默认值见 appDefaults.json，设置里可改） */
  water: z.strictObject({
    mlPerKg: z.number().positive(),
    extraMlByLoadType: z.record(LoadTypeSchema, z.number().nonnegative()),
    /** 杯子容量：点「+」一次加多少 */
    cupMl: z.number().int().positive(),
    quickAddMl: z.number().int().positive(),
  }),
  /** 每个力量动作的加重步长（kg），key 为 exerciseId；没有的用 rules.progression.incrementKg 默认值 */
  incrementKg: z.record(z.string(), Kg),
  saveThumbnails: z.boolean(),
  /** 健康数据同步。令牌只存在这台设备上，导出备份时不包含 */
  sync: z.strictObject({
    token: z.string().nullable(),
    /** App 上次成功拉取的时间 */
    lastPulledAt: Timestamp.nullable(),
    /** 服务器上最近一次收到快捷指令数据的时间（拉取时顺带返回） */
    lastReceivedAt: Timestamp.nullable(),
  }),
  updatedAt: Timestamp,
});
export type Settings = z.output<typeof SettingsSchema>;

// ---------- myFoods：个人食物库 ----------

/** 营养数值的基准：每 100 g / 每 100 ml / 每份（只知道一整份时） */
export const NutritionBasisSchema = z.enum(['per100g', 'per100ml', 'perServing']);

export const NutritionSchema = z.strictObject({
  basis: NutritionBasisSchema,
  kcal: z.number().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
});
export type Nutrition = z.output<typeof NutritionSchema>;

export const MyFoodSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  /** 合并用的名字：去空格、统一大小写、全角转半角；同名的食物合并成一条 */
  nameKey: z.string().min(1),
  nutrition: NutritionSchema,
  /** 默认份量，如 { label: '1 盒', grams: 250 }；不知道克数时 grams 为 null */
  defaultServing: z.strictObject({ label: z.string(), grams: z.number().positive().nullable() }).nullable(),
  /** 有条码时关联，下次扫同一条码直接命中 */
  barcode: z.string().regex(/^\d{6,14}$/).nullable(),
  /** 第一次是怎么记进来的；从内置食材表选的为 builtin */
  source: z.union([FoodSourceSchema, z.literal('builtin')]),
  /** 来自内置食材表时对应的条目 id */
  builtinId: z.string().nullable(),
  useCount: z.number().int().nonnegative(),
  lastUsedAt: Timestamp,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type MyFood = z.output<typeof MyFoodSchema>;

// ---------- waterLogs：喝水 ----------

export const WaterLogSchema = z.strictObject({
  id: Id,
  date: IsoDateSchema,
  /** 喝水的时间点；补记过去日期时是那天我选的时间 */
  at: Timestamp,
  ml: z.number().int().min(1).max(3000),
  createdAt: Timestamp,
});
export type WaterLog = z.output<typeof WaterLogSchema>;

// ---------- healthDaily：每天的睡眠 / 步数 / 心率 / HRV ----------

/** 每一项各自记来源；manual = 我手动改过，之后的同步不会覆盖这一项 */
export const HealthSourceSchema = z.enum(['watch', 'manual']);
export type HealthSource = z.output<typeof HealthSourceSchema>;

const Minutes = z.number().int().nonnegative();

export const HealthDailySchema = z.strictObject({
  /** 归属日期：睡眠归到起床那天 */
  date: IsoDateSchema,
  sleep: z
    .strictObject({
      /** 实际睡眠 = 核心 + 深睡 + REM + 未细分睡眠（不含卧床和清醒，重叠已去重） */
      minutes: Minutes,
      /** 入睡 = 第一段睡眠开始；起床 = 最后一段睡眠结束 */
      start: Timestamp,
      end: Timestamp,
      /** 各分段分钟数（手动输入时为 null） */
      stages: z.strictObject({ core: Minutes, deep: Minutes, rem: Minutes, asleep: Minutes, awake: Minutes, inBed: Minutes }).nullable(),
      source: HealthSourceSchema,
      updatedAt: Timestamp,
    })
    .nullable(),
  steps: z.strictObject({ count: z.number().int().nonnegative(), asOf: Timestamp, source: HealthSourceSchema, updatedAt: Timestamp }).nullable(),
  restingHr: z.strictObject({ bpm: z.number().positive(), at: Timestamp, source: HealthSourceSchema, updatedAt: Timestamp }).nullable(),
  /** 当天早上的 HRV（SDNN，毫秒）= 昨晚入睡到今早起床之间样本的平均 */
  hrv: z.strictObject({ ms: z.number().positive(), samples: z.number().int().positive(), source: HealthSourceSchema, updatedAt: Timestamp }).nullable(),
  /** 最近一次被同步数据更新的时间 */
  syncedAt: Timestamp.nullable(),
});
export type HealthDaily = z.output<typeof HealthDailySchema>;

// ---------- dayMoves：手动把本周其他训练日挪到某天 ----------

export const DayMoveSchema = z.strictObject({
  id: Id,
  programId: Id,
  week: z.number().int().min(1),
  dayId: Id,
  /** 原日期，显示为「已挪走」 */
  fromDate: IsoDateSchema,
  /** 改练的日期 */
  toDate: IsoDateSchema,
  createdAt: Timestamp,
});
export type DayMove = z.output<typeof DayMoveSchema>;

// ---------- programs：导入的计划（内置计划不入库，直接读 program.json） ----------

export const ProgramRecordSchema = z.strictObject({
  id: Id,
  /** 原始 JSON，读取时用 parseProgram 校验 */
  data: z.unknown(),
  importedAt: Timestamp,
});
export type ProgramRecord = z.output<typeof ProgramRecordSchema>;

// ---------- 导出 / 导入文件 ----------

export const BACKUP_FORMAT = 'exercise-diet-app-backup';

/** 当前备份格式版本；version 1（第一版导出的文件）导入时先自动升级，见 db/backup.ts */
export const BACKUP_VERSION = 2;

export const BackupSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: Timestamp,
  tables: z.strictObject({
    sessions: z.array(SessionSchema),
    setLogs: z.array(SetLogSchema),
    basketballLogs: z.array(BasketballLogSchema),
    readinessLogs: z.array(ReadinessLogSchema),
    bodyWeights: z.array(BodyWeightSchema),
    meals: z.array(MealSchema),
    settings: z.array(SettingsSchema).max(1),
    dayMoves: z.array(DayMoveSchema),
    programs: z.array(ProgramRecordSchema),
    myFoods: z.array(MyFoodSchema),
    waterLogs: z.array(WaterLogSchema),
    healthDaily: z.array(HealthDailySchema),
  }),
});
export type Backup = z.output<typeof BackupSchema>;
