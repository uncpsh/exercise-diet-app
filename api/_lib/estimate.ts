/**
 * 饮食 AI 估算的核心逻辑（与 Vercel / Vite 开发服务器解耦，便于测试）。
 * key 只从服务器环境变量读，绝不会出现在前端代码里。
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

export interface EstimateEnv {
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  /** 可选：low（默认）/ medium / high / none（不发送 effort，给不支持 effort 的旧模型用） */
  ANTHROPIC_EFFORT?: string;
}

/** 支持服务端拒答兜底（fallbacks: "default"）的模型；其他模型不发这个参数 */
const FALLBACK_MODELS = new Set(['claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

const MAX_IMAGE_BASE64 = 5_000_000; // 前端压缩到长边 1024px 后远小于这个
const SERVER_TIMEOUT_MS = 14_000; // 前端 15 秒超时，这里留 1 秒余量

export const RequestSchema = z
  .object({
    image: z
      .object({
        data: z.string().min(1).max(MAX_IMAGE_BASE64),
        mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
      })
      .optional(),
    text: z.string().trim().max(500).optional(),
  })
  .refine((b) => b.image || b.text, { message: '需要照片或文字描述' });
export type EstimateRequest = z.infer<typeof RequestSchema>;

/** 要求模型输出的严格 JSON 结构 */
export const ModelOutputSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      portion: z.string(),
      kcal: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
      confidence: z.enum(['high', 'medium', 'low']),
    }),
  ),
  note: z.string(),
});

/** 返回给前端的条目：再做一次范围校验，不合理的数据直接判为格式错误 */
const ItemOutSchema = z.object({
  name: z.string().trim().min(1).max(60),
  portion: z.string().trim().max(60),
  kcal: z.number().min(0).max(5000),
  proteinG: z.number().min(0).max(400),
  carbsG: z.number().min(0).max(800),
  fatG: z.number().min(0).max(400),
  confidence: z.enum(['high', 'medium', 'low']),
});
export type EstimatedItem = z.infer<typeof ItemOutSchema>;

export type EstimateErrorCode = 'not_configured' | 'bad_request' | 'ai_error' | 'bad_output' | 'refused' | 'no_food' | 'timeout';

export type EstimateResult =
  | { status: 200; body: { items: EstimatedItem[]; note: string } }
  | { status: number; body: { error: string; code: EstimateErrorCode } };

const SYSTEM_PROMPT = `你是一名运动营养师，帮一位篮球运动员估算一餐的热量和营养。
规则：
- 只根据用户给的照片或文字估算，把能识别的每一种食物或饮品各列一条。
- 中餐按中国大陆常见的一人份估算（例如一碗米饭约 200 g 熟重，一份盖饭约 450 g，一杯豆浆约 250 ml）。份量描述用中文写成「1 碗（约 200 g）」这样的格式。
- kcal、protein_g、carbs_g、fat_g 都是这一条整份的数值，用整数或 1 位小数。
- 看不清或做法不确定时，按最常见的做法估算，并把 confidence 设为 low；能明确认出且份量清楚时设为 high。
- 如果没有食物，items 返回空数组，并在 note 里说明。
- note 用一句简短的中文说明估算依据或需要注意的地方。`;

export function isConfigured(env: EstimateEnv): boolean {
  return !!env.ANTHROPIC_API_KEY?.trim() && !!env.ANTHROPIC_MODEL?.trim();
}

export function statusBody(env: EstimateEnv) {
  return { configured: isConfigured(env), model: isConfigured(env) ? env.ANTHROPIC_MODEL!.trim() : null };
}

type MinimalClient = Pick<Anthropic, 'beta'>;

export async function estimateFood(
  rawBody: unknown,
  env: EstimateEnv,
  createClient: (apiKey: string) => MinimalClient = (apiKey) => new Anthropic({ apiKey, timeout: SERVER_TIMEOUT_MS, maxRetries: 0 }),
): Promise<EstimateResult> {
  if (!isConfigured(env)) {
    return { status: 503, body: { code: 'not_configured', error: 'AI 估算未配置（缺少 ANTHROPIC_API_KEY 或 ANTHROPIC_MODEL），请手动记录。' } };
  }
  const parsedReq = RequestSchema.safeParse(rawBody);
  if (!parsedReq.success) {
    return { status: 400, body: { code: 'bad_request', error: parsedReq.error.issues[0]?.message ?? '请求格式不对' } };
  }
  const req = parsedReq.data;
  const model = env.ANTHROPIC_MODEL!.trim();
  const effort = (env.ANTHROPIC_EFFORT ?? 'low').trim();

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (req.image) content.push({ type: 'image', source: { type: 'base64', media_type: req.image.mediaType, data: req.image.data } });
  content.push({
    type: 'text',
    text: req.image ? `请估算这张照片里的这一餐。${req.text ? `补充说明：${req.text}` : ''}` : `请估算这一餐：${req.text}`,
  });

  const fallback = FALLBACK_MODELS.has(model);
  let response;
  try {
    response = await createClient(env.ANTHROPIC_API_KEY!.trim()).beta.messages.parse({
      model,
      max_tokens: 4000,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content }],
      output_config: {
        format: betaZodOutputFormat(ModelOutputSchema),
        ...(effort && effort !== 'none' ? { effort: effort as 'low' | 'medium' | 'high' } : {}),
      },
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
  } catch (error) {
    if (error instanceof Anthropic.APIConnectionTimeoutError) {
      return { status: 504, body: { code: 'timeout', error: 'AI 估算超时，请重试或手动记录。' } };
    }
    if (error instanceof Anthropic.AuthenticationError) {
      return { status: 502, body: { code: 'ai_error', error: 'API key 无效，请检查服务器环境变量。' } };
    }
    if (error instanceof Anthropic.RateLimitError) {
      return { status: 502, body: { code: 'ai_error', error: 'AI 服务繁忙，请稍后再试或手动记录。' } };
    }
    if (error instanceof Anthropic.APIError) {
      return { status: 502, body: { code: 'ai_error', error: `AI 服务出错（${error.status ?? '网络'}），请手动记录。` } };
    }
    // 结构化输出解析失败等
    return { status: 502, body: { code: 'bad_output', error: 'AI 返回的内容格式不对，请重试或手动记录。' } };
  }

  if (response.stop_reason === 'refusal') {
    return { status: 422, body: { code: 'refused', error: 'AI 没有完成这次估算，请换个描述或手动记录。' } };
  }
  const output = response.parsed_output;
  if (response.stop_reason === 'max_tokens' || !output) {
    return { status: 502, body: { code: 'bad_output', error: 'AI 返回的内容格式不对，请重试或手动记录。' } };
  }
  const items = z.array(ItemOutSchema).safeParse(
    output.items.map((i) => ({
      name: i.name,
      portion: i.portion,
      kcal: Math.round(i.kcal),
      proteinG: Math.round(i.protein_g * 10) / 10,
      carbsG: Math.round(i.carbs_g * 10) / 10,
      fatG: Math.round(i.fat_g * 10) / 10,
      confidence: i.confidence,
    })),
  );
  if (!items.success) {
    return { status: 502, body: { code: 'bad_output', error: 'AI 返回的数值不合理，请重试或手动记录。' } };
  }
  if (items.data.length === 0) {
    return { status: 422, body: { code: 'no_food', error: output.note || '没有识别到食物，请换张照片或手动记录。' } };
  }
  return { status: 200, body: { items: items.data, note: output.note } };
}
