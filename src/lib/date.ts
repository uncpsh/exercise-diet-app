/**
 * 本地日历日工具。
 *
 * 全 App 的日期一律用 'YYYY-MM-DD' 字符串表示「设备本地时区的日历日」。
 * 日期加减、星期计算只做纯整数日历运算（Howard Hinnant 的 days-from-civil 算法），
 * 不经过 Date 对象，所以不会被时区或夏令时影响。
 * 唯一读取系统时钟的地方是 todayLocal()，它用本地时区的年/月/日，禁止用 toISOString()。
 */

export type IsoDate = string;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(s: string): { y: number; m: number; d: number } | null {
  const match = ISO_DATE_RE.exec(s);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

export function isValidIsoDate(s: string): boolean {
  return parseIsoDate(s) !== null;
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  return [31, isLeapYear(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}

/** 'YYYY-MM-DD' → 距 1970-01-01 的天数 */
export function toDayNumber(s: IsoDate): number {
  const parsed = parseIsoDate(s);
  if (!parsed) throw new Error(`非法日期：${s}`);
  const { m, d } = parsed;
  const y = parsed.y - (m <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** 距 1970-01-01 的天数 → 'YYYY-MM-DD' */
export function fromDayNumber(n: number): IsoDate {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function addDays(s: IsoDate, days: number): IsoDate {
  return fromDayNumber(toDayNumber(s) + days);
}

/** b 比 a 晚多少天 */
export function diffDays(a: IsoDate, b: IsoDate): number {
  return toDayNumber(b) - toDayNumber(a);
}

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** 0 = 周一 … 6 = 周日 */
export function weekdayIndex(s: IsoDate): number {
  // 1970-01-01 是周四（索引 3）
  return (((toDayNumber(s) + 3) % 7) + 7) % 7;
}

export function weekdayOf(s: IsoDate): Weekday {
  return WEEKDAYS[weekdayIndex(s)]!;
}

/** 设备本地时区的「今天」。不要改成 toISOString().slice(0, 10)（那是 UTC 日期）。 */
export function todayLocal(now: Date = new Date()): IsoDate {
  return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** 某个本地日历日的某个钟点（本地时区）→ epoch 毫秒 */
export function localTimestamp(s: IsoDate, hour = 12, minute = 0): number {
  const p = parseIsoDate(s);
  if (!p) throw new Error(`非法日期：${s}`);
  return new Date(p.y, p.m - 1, p.d, hour, minute).getTime();
}

const WEEKDAY_CN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function weekdayLabel(s: IsoDate): string {
  return WEEKDAY_CN[weekdayIndex(s)]!;
}

/** 10月15日 */
export function monthDayLabel(s: IsoDate): string {
  const p = parseIsoDate(s);
  return p ? `${p.m}月${p.d}日` : s;
}

/** 10/15 */
export function shortDate(s: IsoDate): string {
  const p = parseIsoDate(s);
  return p ? `${p.m}/${p.d}` : s;
}
