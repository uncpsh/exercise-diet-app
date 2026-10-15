/**
 * 用户数据表（IndexedDB / Dexie）的 schema。
 *
 * 约定：
 * - `date` 一律是设备本地日历日 'YYYY-MM-DD'（见 lib/date.ts），不存 UTC 日期。
 * - 时间点（startedAt、loggedAt…）一律是 epoch 毫秒，只用来算时长和排序。
 * - 可以由记录推导的东西不存：进阶建议、跳跃累计、每周负荷、session 负荷（= 分钟 × sRPE）都实时计算。
 * - 导出 JSON 就是这些表的原样快照；导入时用这里的 zod schema 逐条校验。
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

export const FoodItemSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  /** 份量描述，如「1 碗（约 300 g）」 */
  portion: z.string(),
  /** 相对 portion 的倍数；改份量时营养数值按比例缩放 */
  servings: z.number().positive(),
  /** 以下均为当前 servings 下的总量 */
  kcal: z.number().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  /** AI 给的置信度；手动录入为 null */
  confidence: z.enum(['high', 'medium', 'low']).nullable(),
});
export type FoodItem = z.output<typeof FoodItemSchema>;

export const MealSchema = z.strictObject({
  id: Id,
  date: IsoDateSchema,
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  items: z.array(FoodItemSchema).min(1),
  source: z.enum(['photo', 'text', 'reuse', 'manual']),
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
  /** 每个力量动作的加重步长（kg），key 为 exerciseId；没有的用 rules.progression.incrementKg 默认值 */
  incrementKg: z.record(z.string(), Kg),
  saveThumbnails: z.boolean(),
  updatedAt: Timestamp,
});
export type Settings = z.output<typeof SettingsSchema>;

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

export const BackupSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(1),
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
  }),
});
export type Backup = z.output<typeof BackupSchema>;
