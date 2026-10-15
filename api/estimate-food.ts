/**
 * Vercel Serverless Function：POST /api/estimate-food
 *   GET  → { configured, model }（前端用来决定 AI 按钮显示「未配置」）
 *   POST → { items, note } 或 { error, code }
 * 环境变量：ANTHROPIC_API_KEY、ANTHROPIC_MODEL（必填），ANTHROPIC_EFFORT（选填，默认 low）
 */
import { estimateFood, statusBody } from './_lib/estimate.js';

const env = () => ({
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
  ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL,
  ANTHROPIC_EFFORT: process.env.ANTHROPIC_EFFORT,
});

export function GET(): Response {
  return Response.json(statusBody(env()), { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ code: 'bad_request', error: '请求不是合法的 JSON' }, { status: 400 });
  }
  const result = await estimateFood(body, env());
  return Response.json(result.body, { status: result.status, headers: { 'cache-control': 'no-store' } });
}
