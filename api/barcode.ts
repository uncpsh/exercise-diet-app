/**
 * Vercel Serverless Function：GET /api/barcode?code=6901939621257
 * 代理查询 Open Food Facts（公开 API，不需要 key）。环境变量 OFF_CONTACT 选填（写进 User-Agent 的联系方式）。
 */
import { lookupBarcode } from './_lib/barcode.js';

export async function GET(request: Request): Promise<Response> {
  const code = new URL(request.url).searchParams.get('code')?.trim() ?? '';
  const result = await lookupBarcode(code, { OFF_CONTACT: process.env.OFF_CONTACT });
  const cache = result.cacheSeconds > 0 ? `public, s-maxage=${result.cacheSeconds}, max-age=0` : 'no-store';
  return Response.json(result.body, { status: result.status, headers: { 'cache-control': cache } });
}
