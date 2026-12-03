/**
 * 训练计划（program.json）的 schema。
 *
 * 结构分四层：
 *   计划层   Program：名称、日期、周次 weeks、周日程 schedules
 *   训练日层 Day：热身、预计时长、要点、动作槽位 slots（按计划顺序）
 *   动作层   Exercise（动作库，跨训练日共用同一 id，进阶和进度图按 id 追踪）
 *            + Slot（某训练日里的一个动作位置：优先级、基础处方）
 *   按周覆盖 WeekOverride：某几周对某个槽位的处方补丁，未列出的沿用基础版（W1）
 * 规则参数全部在 rules 里，组件里不硬编码。
 *
 * JSON 里的区间可写成数字 `3` 或 `[6, 8]`，解析后统一为 { min, max }。
 * 跨字段的引用检查（动作 id 是否存在、日期是否连续等）在 validateProgram.ts。
 */
import { z } from 'zod';
import { isValidIsoDate, WEEKDAYS } from '../lib/date';

// ---------- 基础类型 ----------

export const IsoDateSchema = z.string().refine(isValidIsoDate, { message: '日期必须是合法的 YYYY-MM-DD' });

export const RangeSchema = z
  .union([z.number(), z.tuple([z.number(), z.number()])])
  .transform((v) => (typeof v === 'number' ? { min: v, max: v } : { min: v[0], max: v[1] }))
  .refine((r) => r.min <= r.max, { message: '区间下限不能大于上限' });
export type Range = z.output<typeof RangeSchema>;

export const ExerciseTypeSchema = z.enum(['strength', 'plyo', 'sprint', 'cod', 'conditioning', 'skill', 'mobility']);
export type ExerciseType = z.output<typeof ExerciseTypeSchema>;

/** upper / lower 决定加重步长；core 为躯干稳定类（不自动加重） */
export const BodyRegionSchema = z.enum(['upper', 'lower', 'core']);
export type BodyRegion = z.output<typeof BodyRegionSchema>;

/** 时间不够时删除 accessory */
export const PrioritySchema = z.enum(['main', 'accessory']);
export type Priority = z.output<typeof PrioritySchema>;

export const LoadTypeSchema = z.enum(['high', 'low', 'rest', 'taper', 'game']);
export type LoadType = z.output<typeof LoadTypeSchema>;

export const ReadinessColorSchema = z.enum(['GREEN', 'YELLOW', 'RED']);
export type ReadinessColor = z.output<typeof ReadinessColorSchema>;

export const WeekdaySchema = z.enum(WEEKDAYS);

// ---------- 动作层 ----------

export const ExerciseSchema = z.strictObject({
  name: z.string().min(1),
  type: ExerciseTypeSchema,
  /** 仅 strength 必填 */
  bodyRegion: BodyRegionSchema.optional(),
  /** 分左右：处方次数/距离/时长按每侧计，记录时左右分开 */
  perSide: z.boolean().default(false),
  /** 自重动作：不建议重量，只显示上次表现 */
  isBodyweight: z.boolean().default(false),
  /** 仅 strength：是否按第 4.5 节自动给建议重量 */
  autoProgress: z.boolean().default(false),
  /** 每完成 1 次（perSide 时为每侧 1 次）计入的独立跳跃数；只有 plyo > 0 */
  jumpContacts: z.number().int().min(0).default(0),
  requiresPartner: z.boolean().default(false),
  /** 需要的器械 id，用于替换规则（如 hex_bar）以及以后的出差模式 */
  requiresEquipment: z.array(z.string()).default([]),
  /** 规则引用的标签，如 rsa / scrimmage（YELLOW 取消、周五全场后取消） */
  tags: z.array(z.string()).default([]),
  /** 记录重量时的提示，如「填单只哑铃重量」 */
  weightNote: z.string().optional(),
  /** 动作要点，训练中显示 */
  cues: z.array(z.string()).default([]),
});
export type Exercise = z.output<typeof ExerciseSchema>;

export const IntensitySchema = z
  .strictObject({
    rpe: RangeSchema.optional(),
    percent: RangeSchema.optional(),
    text: z.string().optional(),
  })
  .refine((i) => i.rpe !== undefined || i.percent !== undefined || i.text !== undefined, {
    message: '强度至少要有 rpe / percent / text 之一',
  });
export type Intensity = z.output<typeof IntensitySchema>;

const PrescriptionPartSchema = z.strictObject({
  label: z.string(),
  durationMin: RangeSchema,
});

const prescriptionShape = {
  sets: z.number().int().min(1),
  /** 每组次数（perSide 时为每侧）；可为区间如 6–8 */
  reps: RangeSchema.optional(),
  /** 次数单位，默认「次」，如二次起跳为「对」 */
  repUnit: z.string().optional(),
  /** 单段距离（m）；perSide 时为每侧 */
  distanceM: z.number().positive().optional(),
  /** 多段距离，如 COD 5 m + 3 m → [5, 3] */
  segmentsM: z.array(z.number().positive()).min(2).optional(),
  /** 每组时长（分钟），如单车 25、对抗每段 2 */
  durationMin: RangeSchema.optional(),
  /** 静力保持（秒），如侧桥 20–30 秒/侧 */
  holdSec: RangeSchema.optional(),
  /** 一个槽位内的先后分段，如 控球 8 分钟 → 投篮 10 分钟 */
  parts: z.array(PrescriptionPartSchema).min(2).optional(),
  intensity: IntensitySchema.optional(),
  /** 组间休息（秒）；计时器默认用下限 */
  restSec: RangeSchema.optional(),
  /** 组内每次之间的休息（秒），如 CMJ 次间 15–20 秒、RSA 每次 25–30 秒 */
  repRestSec: RangeSchema.optional(),
  restNote: z.string().optional(),
  note: z.string().optional(),
};

export const PrescriptionSchema = z.strictObject(prescriptionShape);
export type Prescription = z.output<typeof PrescriptionSchema>;

/** 按周覆盖 / 替换规则用的处方补丁：列出的字段整体替换，未列出的沿用 */
export const PrescriptionPatchSchema = z.strictObject(prescriptionShape).partial();
export type PrescriptionPatch = z.output<typeof PrescriptionPatchSchema>;

export const SlotSchema = z.strictObject({
  /** 在当天内唯一 */
  id: z.string().min(1),
  exerciseId: z.string().min(1),
  /** 当天显示名，缺省用动作库名称 */
  name: z.string().optional(),
  priority: PrioritySchema,
  /** false = 基础版（W1）不做，由按周覆盖开启（如周六单脚起跳 W3 起才做） */
  enabled: z.boolean().default(true),
  /** 可二选一的其他动作，如「引体向上 / 高位下拉」 */
  alternatives: z.array(z.string()).default([]),
  prescription: PrescriptionSchema,
  /** PDF 出处，如 "p1"、"p5-01" */
  src: z.string().optional(),
});
export type Slot = z.output<typeof SlotSchema>;

// ---------- 训练日层 ----------

export const DaySchema = z.strictObject({
  kind: z.enum(['training', 'rest', 'game']),
  /** 短标签，如「C 日」「赛前 6 天」 */
  label: z.string(),
  /** 主题，如「减速 + 变向 + 单腿」 */
  title: z.string(),
  loadType: LoadTypeSchema,
  /** 预计总时长（分钟） */
  durationMin: RangeSchema.optional(),
  warmup: z
    .strictObject({
      durationMin: RangeSchema,
      steps: z.array(z.string()),
    })
    .optional(),
  slots: z.array(SlotSchema).default([]),
  cooldown: z.array(z.string()).default([]),
  /** 当日要点 */
  notes: z.array(z.string()).default([]),
  src: z.string().optional(),
});
export type Day = z.output<typeof DaySchema>;

// ---------- 计划层 ----------

export const ScheduleSchema = z.strictObject({
  mon: z.string(),
  tue: z.string(),
  wed: z.string(),
  thu: z.string(),
  fri: z.string(),
  sat: z.string(),
  sun: z.string(),
});
export type Schedule = z.output<typeof ScheduleSchema>;

export const WeekSchema = z.strictObject({
  week: z.number().int().min(1),
  /** 该周周一 */
  startDate: IsoDateSchema,
  /** schedules 里的 key */
  schedule: z.string(),
  label: z.string().optional(),
  notes: z.array(z.string()).default([]),
});
export type Week = z.output<typeof WeekSchema>;

export const WeekOverrideSchema = z.strictObject({
  weeks: z.array(z.number().int().min(1)).min(1),
  dayId: z.string(),
  slotId: z.string(),
  enabled: z.boolean().optional(),
  name: z.string().optional(),
  prescription: PrescriptionPatchSchema.optional(),
  src: z.string().optional(),
});
export type WeekOverride = z.output<typeof WeekOverrideSchema>;

// ---------- 规则参数 ----------

const ToggleSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  /** 缺这件器械时，requiresEquipment 含它的动作按 substitutions 替换 */
  missingEquipment: z.string().optional(),
  /** 没有同伴时，requiresPartner 的动作按 substitutions 替换 */
  missingPartner: z.boolean().optional(),
  /** 删除该优先级的全部动作 */
  dropPriority: PrioritySchema.optional(),
  note: z.string().optional(),
});
export type Toggle = z.output<typeof ToggleSchema>;

const SubstitutionSchema = z.strictObject({
  toggle: z.string(),
  exerciseId: z.string(),
  replaceWith: z.string(),
  name: z.string().optional(),
  /** 叠加在当周处方上的补丁，未列出的字段（组数、段长、休息等）沿用当周 */
  prescription: PrescriptionPatchSchema.default({}),
  note: z.string().optional(),
  src: z.string().optional(),
});
export type Substitution = z.output<typeof SubstitutionSchema>;

const ReplacementOptionSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  /** 选这个选项后，session 记为什么状态 */
  sessionStatus: z.enum(['completed', 'rested']),
  /** 当天饮食负荷类型改为什么；null = 不变 */
  dietLoadType: LoadTypeSchema.nullable(),
  slots: z.array(SlotSchema).default([]),
});

const IncrementSchema = z.strictObject({ min: z.number().positive(), max: z.number().positive(), default: z.number().positive() });

export const RulesSchema = z.strictObject({
  jumpBudget: z.strictObject({
    /** key 为周次；没有的周（如 W6）只显示累计不显示预算 */
    byWeek: z.record(z.string(), z.number().int().positive()),
    countsBasketball: z.boolean(),
    note: z.string(),
    src: z.string().optional(),
  }),
  readiness: z.strictObject({
    red: z.strictObject({
      sorenessAtLeast: z.number().int(),
      onPainOrLimp: z.boolean(),
      onIllnessOrSevereFatigue: z.boolean(),
    }),
    yellow: z.strictObject({
      sorenessAtLeast: z.number().int(),
      onPoorSleep: z.boolean(),
      onHeavyWarmup: z.boolean(),
      /** 第二版：手表提示（HRV 偏低 / 静息心率偏高）也算 YELLOW 条件；旧计划文件没有这一项时默认算 */
      onWatchAlert: z.boolean().default(true),
    }),
    descriptions: z.record(ReadinessColorSchema, z.string()),
    src: z.string().optional(),
  }),
  adjustments: z.strictObject({
    yellow: z.strictObject({
      volume: z.strictObject({
        types: z.array(ExerciseTypeSchema),
        targetReducePct: z.number(),
        minReducePct: z.number(),
        maxReducePct: z.number(),
        reduceFirst: z.enum(['sets', 'reps']),
        minSets: z.number().int().min(1),
      }),
      strength: z.strictObject({
        setsFactor: z.number().positive(),
        rounding: z.enum(['nearest']),
        minSets: z.number().int().min(1),
        rpeCap: z.number(),
      }),
      cancelTags: z.array(z.string()),
      unchangedTypes: z.array(ExerciseTypeSchema),
    }),
    red: z.strictObject({
      options: z.array(ReplacementOptionSchema).min(1),
      note: z.string(),
    }),
    src: z.string().optional(),
  }),
  toggles: z.array(ToggleSchema),
  substitutions: z.array(SubstitutionSchema),
  progression: z.strictObject({
    increase: z.strictObject({
      maxLastSetRpe: z.number(),
      requireReadiness: ReadinessColorSchema,
      requireAllSetsAtTarget: z.boolean(),
    }),
    /** 次数为区间时：全部组达到上限才可加重，达到下限算保持 */
    repRange: z.strictObject({ increaseAt: z.enum(['max']), holdAt: z.enum(['min']) }),
    holdLastSetRpe: z.number(),
    decrease: z.strictObject({
      minLastSetRpe: z.number(),
      loadPct: z.number().positive(),
      options: z.array(z.enum(['reduceLoad', 'dropSet'])).min(1),
      default: z.enum(['reduceLoad', 'dropSet']),
      roundToIncrement: z.boolean(),
    }),
    noIncreaseWeeks: z.array(z.number().int()),
    noIncreaseWhenSetsIncreasedVsPrevWeek: z.boolean(),
    /** 默认加重步长；设置里可按动作改 */
    incrementKg: z.strictObject({ upper: IncrementSchema, lower: IncrementSchema }),
    src: z.string().optional(),
  }),
  sprintStop: z.strictObject({
    types: z.array(ExerciseTypeSchema),
    consecutive: z.number().int().min(1),
    slowerThanBestPct: z.number().positive(),
    message: z.string(),
    src: z.string().optional(),
  }),
  rsaStop: z.strictObject({
    tag: z.string(),
    dropPct: z.number().positive(),
    message: z.string(),
    src: z.string().optional(),
  }),
  lossOfControl: z.strictObject({
    types: z.array(ExerciseTypeSchema),
    label: z.string(),
    src: z.string().optional(),
  }),
  basketball: z.strictObject({
    types: z.array(z.strictObject({ id: z.string(), label: z.string() })).min(1),
    replaceTrainingDay: z.strictObject({
      types: z.array(z.string()),
      rpeAtLeast: z.number(),
      orIntenseFullCourt: z.boolean(),
      message: z.string(),
      src: z.string().optional(),
    }),
    intenseFullCourtNextDay: z.strictObject({
      triggerWeekday: WeekdaySchema,
      targetWeekday: WeekdaySchema,
      cancelTags: z.array(z.string()),
      replacementSlots: z.array(SlotSchema),
      message: z.string(),
      /** 记篮球时给的提示（说明明天会怎么调整）；旧计划文件没有这一项时用周六 RSA 的说法 */
      notice: z.string().optional(),
      src: z.string().optional(),
    }),
    plyoWarning: z.strictObject({
      withinHours: z.number().positive(),
      rpeAtLeast: z.number(),
      message: z.string(),
      src: z.string().optional(),
    }),
    countsTowardWeeklyLoad: z.boolean(),
    countsTowardJumpBudget: z.boolean(),
    /** 当天记了计划外篮球，饮食负荷类型提升为 */
    dietLoadType: LoadTypeSchema,
  }),
});
export type Rules = z.output<typeof RulesSchema>;

export const ProgramSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().min(1),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  gameDate: IsoDateSchema.nullable(),
  /** 全程通用要点 */
  notes: z.array(z.string()).default([]),
  exercises: z.record(z.string(), ExerciseSchema),
  days: z.record(z.string(), DaySchema),
  schedules: z.record(z.string(), ScheduleSchema),
  weeks: z.array(WeekSchema).min(1),
  weekOverrides: z.array(WeekOverrideSchema).default([]),
  rules: RulesSchema,
});
export type Program = z.output<typeof ProgramSchema>;
export type ProgramInput = z.input<typeof ProgramSchema>;
