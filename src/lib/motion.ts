/**
 * 动效基础：阻尼弹簧，两种用法
 *  1. 当 CSS 缓动用：采样成 linear() 曲线，写进 CSS 变量 --spring-<名字>（不支持 linear() 的浏览器用 index.css 里的近似曲线）
 *  2. 手势用：JS 逐帧驱动，松手时的速度直接带进弹簧（下拉关闭弹层、左滑删除、导航胶囊）
 * 系统开了「减弱动态效果」时，所有 JS 动画直接跳到终点。
 */
import { useLayoutEffect } from 'react';

export interface Spring {
  stiffness: number;
  damping: number;
  mass?: number;
}

export const SPRINGS = {
  /** 按钮松手：96% → 约 102% → 100%（阻尼比约 0.25） */
  press: { stiffness: 400, damping: 10 },
  /** 底部导航胶囊的前沿 */
  nav: { stiffness: 320, damping: 26 },
  /** 胶囊的后沿：更软，晚半拍出发 */
  navTrail: { stiffness: 260, damping: 25 },
  /** 弹层进入、左滑行归位 */
  sheet: { stiffness: 340, damping: 32 },
  /** 换页推入 / 返回：临界阻尼，看不出回弹 */
  page: { stiffness: 260, damping: 30 },
  /** 长按菜单、小弹窗：轻微回弹 */
  pop: { stiffness: 380, damping: 24 },
  /** 数字 +1 时胶囊弹一下 */
  bump: { stiffness: 300, damping: 14 },
} satisfies Record<string, Spring>;

export const reducedMotion = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 模拟弹簧把 x 从 from 拉向 to：每 1/240 秒一个采样，直到静止 */
export function simulate(s: Spring, from: number, to: number, v0 = 0, eps = 0.001): { xs: number[]; duration: number } {
  const m = s.mass ?? 1;
  const dt = 1 / 240;
  const span = Math.max(Math.abs(to - from), Math.abs(v0) / 10, 1e-6);
  let x = from;
  let v = v0;
  let t = 0;
  let still = 0;
  const xs = [x];
  while (t < 3) {
    const a = (-s.stiffness * (x - to) - s.damping * v) / m;
    v += a * dt;
    x += v * dt;
    t += dt;
    xs.push(x);
    if (Math.abs(x - to) / span < eps && Math.abs(v) / span < eps * 10) {
      if (++still > 10) break;
    } else still = 0;
  }
  xs[xs.length - 1] = to;
  return { xs, duration: t };
}

/** 弹簧 → CSS linear() 缓动 + 自然时长 */
export function springEasing(s: Spring, points = 60): { easing: string; ms: number } {
  const { xs, duration } = simulate(s, 0, 1);
  const out: string[] = [];
  for (let i = 0; i <= points; i++) out.push(String(+xs[Math.round((i / points) * (xs.length - 1))]!.toFixed(4)));
  out[out.length - 1] = '1';
  return { easing: `linear(${out.join(', ')})`, ms: Math.round(duration * 1000) };
}

/** 把每根弹簧写成 --spring-<名字> / --spring-<名字>-ms。不支持 linear() 时保留 CSS 里的近似值 */
export function installSpringVars(): void {
  if (typeof CSS === 'undefined' || !CSS.supports('transition-timing-function', 'linear(0, 1)')) return;
  const root = document.documentElement.style;
  for (const [name, s] of Object.entries(SPRINGS)) {
    const { easing, ms } = springEasing(s);
    root.setProperty(`--spring-${name}`, easing);
    root.setProperty(`--spring-${name}-ms`, `${ms}ms`);
  }
}

/** 一根弹簧在给定初速度下的关键帧值（例如在静止值附近弹一下） */
export function springValues(s: Spring, from: number, to: number, v0: number, frames = 40): { values: number[]; ms: number } {
  const { xs, duration } = simulate(s, from, to, v0);
  const values: number[] = [];
  for (let i = 0; i <= frames; i++) values.push(xs[Math.round((i / frames) * (xs.length - 1))]!);
  return { values, ms: Math.round(duration * 1000) };
}

/**
 * 用弹簧逐帧驱动一个值。velocity 单位是「每秒」，手势松手的速度可以直接带进来。返回取消函数。
 */
export function animate(
  from: number,
  to: number,
  s: Spring,
  onFrame: (x: number) => void,
  opts: { velocity?: number; precision?: number; onDone?: () => void } = {},
): () => void {
  if (reducedMotion()) {
    onFrame(to);
    opts.onDone?.();
    return () => {};
  }
  const m = s.mass ?? 1;
  const precision = opts.precision ?? 0.1;
  let x = from;
  let v = opts.velocity ?? 0;
  let last = performance.now();
  let raf = 0;
  let stopped = false;
  const step = (now: number) => {
    if (stopped) return;
    let dt = Math.min(0.064, (now - last) / 1000);
    last = now;
    const h = 1 / 240;
    while (dt > 0) {
      const d = Math.min(h, dt);
      const a = (-s.stiffness * (x - to) - s.damping * v) / m;
      v += a * d;
      x += v * d;
      dt -= d;
    }
    if (Math.abs(x - to) < precision && Math.abs(v) < precision * 10) {
      onFrame(to);
      opts.onDone?.();
      return;
    }
    onFrame(x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}

/** 松手速度（每秒）：取最后约 100ms 的 [时间, 位置] 采样 */
export function releaseVelocity(samples: readonly [number, number][]): number {
  if (samples.length < 2) return 0;
  const end = samples[samples.length - 1]!;
  let i = samples.length - 2;
  while (i > 0 && end[0] - samples[i]![0] < 100) i--;
  const start = samples[i]!;
  const dt = (end[0] - start[0]) / 1000;
  return dt > 0 ? (end[1] - start[1]) / dt : 0;
}

/** 弹一下（数字 +1、胶囊）：只动 transform */
export function bump(el: Element | null | undefined, strength = 2.4): void {
  if (!el || reducedMotion() || !(el as HTMLElement).animate) return;
  const { values, ms } = springValues(SPRINGS.bump, 1, 1, strength);
  (el as HTMLElement).animate(
    values.map((v) => ({ transform: `scale(${v.toFixed(4)})` })),
    { duration: ms, easing: 'linear' },
  );
}

// ---------------- 跟随滚动的动画 ----------------

const SCROLL_TIMELINE = typeof CSS !== 'undefined' && CSS.supports('animation-timeline: scroll()');

/**
 * 把一个 @keyframes 动画绑到页面滚动的 start..end 像素之间。
 * 支持 CSS 滚动驱动动画的浏览器在合成线程上跑（惯性滚动时也不掉帧）；不支持时用被动滚动监听拨动暂停的动画。
 */
export function scrollLink(el: HTMLElement, name: string, start: number, end: number): () => void {
  const st = el.style as CSSStyleDeclaration & Record<string, string>;
  st.animationName = name;
  st.animationTimingFunction = 'linear';
  st.animationFillMode = 'both';
  if (SCROLL_TIMELINE) {
    st.animationDuration = 'auto';
    st.animationTimeline = 'scroll(root)';
    st.animationRange = `${start}px ${Math.max(end, start + 1)}px`;
    return () => {
      st.animationName = '';
      st.animationTimeline = '';
      st.animationRange = '';
    };
  }
  st.animationDuration = '1s';
  st.animationPlayState = 'paused';
  let raf = 0;
  const update = () => {
    raf = 0;
    const p = Math.min(1, Math.max(0, (window.scrollY - start) / Math.max(1, end - start)));
    st.animationDelay = `${-p * 0.999}s`;
  };
  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  update();
  window.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    window.removeEventListener('scroll', onScroll);
    cancelAnimationFrame(raf);
    st.animationName = '';
    st.animationDelay = '';
    st.animationPlayState = '';
  };
}

/** Hook：布局完成后再算范围（可以用量出来的位置） */
export function useScrollLinks(compute: () => [HTMLElement | null | undefined, string, number, number][] | null, deps: unknown[]): void {
  useLayoutEffect(() => {
    if (reducedMotion()) return;
    const list = compute();
    if (!list) return;
    const undo = list.map(([el, name, a, b]) => (el ? scrollLink(el, name, a, b) : null)).filter(Boolean) as (() => void)[];
    return () => undo.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
