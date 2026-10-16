/**
 * 生成一份和 iPhone 快捷指令格式一样的健康数据（昨晚的睡眠、今天和昨天的步数、静息心率、HRV），打印到标准输出。
 * 用来在没有 iPhone 的情况下测试 /api/health-sync：
 *
 *   npx tsx scripts/health-sample.ts | curl -sS -X POST "http://localhost:5180/api/health-sync" \
 *     -H "Authorization: Bearer $SYNC_TOKEN" -H "Content-Type: application/json" --data-binary @-
 *
 * 可选参数：--sleep 6.5（昨晚睡几小时，默认 7）--wake 06:40（起床时间）--days-ago 1（模拟几天前的那次发送）
 */
const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};

const sleepHours = Number(arg('sleep', '7'));
const [wh, wm] = arg('wake', '06:40').split(':').map(Number) as [number, number];
const daysAgo = Number(arg('days-ago', '0'));

/** 带本机时区的 ISO 8601，和快捷指令「格式化日期 → ISO 8601」一样，如 2026-10-16T06:40:00+08:00 */
function iso(d: Date): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}
const at = (base: Date, minutes: number) => new Date(base.getTime() + minutes * 60_000);

const wake = new Date();
wake.setDate(wake.getDate() - daysAgo);
wake.setHours(wh, wm, 0, 0);
const sent = at(wake, 5);
const asleep = at(wake, -Math.round(sleepHours * 60) - 15); // 中间醒了 15 分钟
const inBed = at(asleep, -12);

// 按健康 app 的样子分段：核心 / 深睡 / REM 交替，夜里醒一次
const total = Math.round(sleepHours * 60);
const plan: [string, number][] = [
  ['核心睡眠', Math.round(total * 0.25)],
  ['深度睡眠', Math.round(total * 0.15)],
  ['快速动眼睡眠', Math.round(total * 0.1)],
  ['清醒', 15],
  ['核心睡眠', Math.round(total * 0.3)],
  ['快速动眼睡眠', Math.round(total * 0.12)],
];
plan.push(['核心睡眠', total - plan.filter(([v]) => v !== '清醒').reduce((s, [, m]) => s + m, 0)]);
const sleep: { start: string; end: string; value: string }[] = [{ start: iso(inBed), end: iso(at(wake, 3)), value: '卧床' }];
let cursor = asleep;
for (const [value, minutes] of plan) {
  sleep.push({ start: iso(cursor), end: iso(at(cursor, minutes)), value });
  cursor = at(cursor, minutes);
}

const dayStart = (offset: number) => {
  const d = new Date(sent);
  d.setDate(d.getDate() + offset);
  d.setHours(0, 0, 0, 0);
  return d;
};

const payload = {
  sentAt: iso(sent),
  sleep,
  // 「查找健康样本」按天分组后的步数：昨天全天、今天到现在
  steps: [
    { start: iso(dayStart(-1)), end: iso(dayStart(0)), value: 9412 },
    { start: iso(dayStart(0)), end: iso(sent), value: 812 },
  ],
  restingHeartRate: [{ start: iso(at(wake, -40)), end: iso(at(wake, -20)), value: '52' }],
  hrv: [-300, -200, -90].map((m, i) => ({ start: iso(at(wake, m)), end: iso(at(wake, m + 1)), value: [48.2, 55.1, 51.7][i] })),
};

process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
