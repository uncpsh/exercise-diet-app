/**
 * 会滚动的数字：只在数值真的变了（和上次看到时不一样）时滚动；打开 App 后第一次出现时从 0 数上来。
 * 来回切换页面不会重播。首帧就显示起始值，不会闪空白。
 * ±1：旧数字往上滑走、新数字从下面滑进来（减少时反过来），只动 transform 和 opacity；
 * 跳得多时用先快后慢的曲线数过去。系统开了「减弱动态效果」时直接显示新值。
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { reducedMotion } from '../lib/motion';

const seen = new Map<string, number>();
const int = (n: number) => String(Math.round(n));

export function RollNum({
  k,
  value,
  format = int,
  onUp,
  className = '',
  testId,
  fromZero = true,
}: {
  /** 这个数字是谁：同一项指标在不同页面用同一个 key，切页面不重播 */
  k: string;
  value: number;
  format?: (n: number) => string;
  /** 比上次看到时变大了（不含第一次出现）：例如让旁边的胶囊弹一下 */
  onUp?: (el: HTMLElement) => void;
  className?: string;
  testId?: string;
  /** 第一次出现时从 0 数上来；false = 第一次直接显示（例如输入用的步进器） */
  fromZero?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  // 首帧显示起始值；之后文字由下面的 effect 直接改（__html 不变，React 不会再碰它）
  const [initial] = useState(() => ({ __html: format(reducedMotion() || !fromZero ? (seen.get(k) ?? value) : (seen.get(k) ?? 0)) }));
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!fromZero && !seen.has(k)) seen.set(k, value);
    const had = seen.has(k);
    const from = had ? seen.get(k)! : 0;
    seen.set(k, value);
    const show = (n: number) => {
      el.textContent = format(n);
    };
    el.classList.remove('down');
    if (from === value || reducedMotion()) {
      show(value);
      return;
    }
    if (had && value > from) onUp?.(el);

    // ±1：像里程表一样，旧的滑走、新的滑进来
    if (Number.isInteger(from) && Number.isInteger(value) && Math.abs(value - from) === 1) {
      el.classList.toggle('down', value < from);
      const o = document.createElement('span');
      o.className = 'r-old';
      o.textContent = format(from);
      const n = document.createElement('span');
      n.className = 'r-new';
      n.textContent = format(value);
      el.replaceChildren(o, n);
      const t = setTimeout(() => show(value), 520);
      return () => {
        clearTimeout(t);
        show(value);
      };
    }

    // 跳得多：先快后慢地数过去
    const dur = Math.min(1100, 600 + Math.abs(value - from) * 0.15);
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 4);
      show(from + (value - from) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    show(from);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      show(value);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, k]);
  return <span ref={ref} className={`roll ${className}`} data-testid={testId} dangerouslySetInnerHTML={initial} />;
}

/** 小数位跟着数值走：整数显示整数，有小数显示一位 */
export const auto = (value: number) => (n: number) => (Number.isInteger(value) ? String(Math.round(n)) : n.toFixed(1));
