import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * 本地开发时把 /api/xxx 交给 api/xxx.ts 处理（线上由 Vercel Function 处理）。
 * key 从 .env.local 的 ANTHROPIC_* 读，只在 Node 端使用；前端只能看到 VITE_ 开头的变量。
 */
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const name = /^\/api\/([a-z-]+)(?:[?/]|$)/.exec(req.url ?? '')?.[1];
        if (!name) return next();
        try {
          const mod = (await server.ssrLoadModule(`/api/${name}.ts`)) as Record<string, ((r: Request) => Response | Promise<Response>) | undefined>;
          const method = req.method ?? 'GET';
          const fn = mod[method];
          if (!fn) {
            res.statusCode = 405;
            res.end();
            return;
          }
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
          if (!headers.has('content-type')) headers.set('content-type', 'application/json');
          const request = new Request(`http://localhost${req.url}`, {
            method,
            headers,
            body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
          });
          const response = await fn(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

export default defineConfig(({ mode, command }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ['ANTHROPIC_', 'OFF_', 'SYNC_', 'KV_', 'UPSTASH_', 'HEALTH_']));
  // 本地开发没配 Upstash 时，健康数据先存在内存里，方便用 curl 模拟快捷指令
  if (command === 'serve' && !process.env.KV_REST_API_URL && !process.env.UPSTASH_REDIS_REST_URL) process.env.HEALTH_STORE ??= 'memory';
  return {
    plugins: [
      react(),
      tailwindcss(),
      localApi(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.png', 'apple-touch-icon.png'],
        manifest: {
          name: '训练 + 饮食',
          short_name: '训练饮食',
          description: '篮球专项训练计划执行与饮食目标',
          lang: 'zh-CN',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#08090c',
          theme_color: '#08090c',
          icons: [
            { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    build: {
      rolldownOptions: {
        output: {
          // 第三方库分成几块，单个文件都在 500 kB 以内，也方便浏览器缓存
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
              { name: 'dexie', test: /node_modules[\\/](dexie|dexie-react-hooks)[\\/]/ },
              { name: 'zod', test: /node_modules[\\/]zod[\\/]/ },
            ],
          },
        },
      },
    },
    test: {
      include: ['src/**/*.test.ts', 'api/**/*.test.ts'],
    },
  };
});
