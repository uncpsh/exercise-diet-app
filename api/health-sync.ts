/**
 * Vercel Serverless Function：/api/health-sync
 * - POST：iPhone 快捷指令发来健康数据（格式见 src/schema/health.ts 和 SHORTCUT.md）
 * - GET ?since=YYYY-MM-DD：App 拉取
 * 都要带请求头 Authorization: Bearer <SYNC_TOKEN>。环境变量见 DEPLOY.md。
 */
import { handleGet, handlePost, type HealthResult } from './_lib/healthSync.js';

const reply = (r: HealthResult) => Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });

export async function POST(request: Request): Promise<Response> {
  return reply(await handlePost(request, { env: process.env }));
}

export async function GET(request: Request): Promise<Response> {
  return reply(await handleGet(request, { env: process.env }));
}
