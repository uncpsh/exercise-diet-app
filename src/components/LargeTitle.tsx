/**
 * 主页面的大标题：往上滚时大标题缩小、淡出，同时顶部出现一条毛玻璃标题栏，小标题淡入——
 * 看起来像大标题收进了标题栏。只动 transform 和 opacity，优先用 CSS 滚动驱动动画，不支持时用滚动监听。
 */
import { useRef } from 'react';
import { useScrollLinks } from '../lib/motion';
import { Photo } from './Skeleton';

export function LargeTitle({ title, className = '' }: { title: string; className?: string }) {
  const big = useRef<HTMLHeadingElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const small = useRef<HTMLDivElement>(null);
  useScrollLinks(
    () => [
      [big.current, 'lt-out', 0, 44],
      [bar.current, 'bar-in', 8, 48],
      [small.current, 'bar-title-in', 22, 50],
    ],
    [],
  );
  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[35] mx-auto max-w-md" style={{ height: 'calc(env(safe-area-inset-top) + 48px)' }} aria-hidden>
        <div ref={bar} className="absolute inset-0 border-b border-white/[0.06] bg-canvas/75 opacity-0 backdrop-blur-xl backdrop-saturate-150" />
        <div ref={small} className="absolute inset-x-16 bottom-0 flex h-12 items-center justify-center truncate text-[17px] font-semibold text-ink opacity-0">
          {title}
        </div>
      </div>
      <h1 ref={big} className={`origin-bottom-left text-2xl font-bold text-ink ${className}`}>
        {title}
      </h1>
    </>
  );
}

/**
 * 详情页头图：随滚动以 0.5 倍速度移动（比页面慢一半，有纵深感）。
 * 里层图片的位移 = 滚动距离 × 0.5，用滚动驱动动画实现。
 */
export function ParallaxHero({ src, height = 200 }: { src: string; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useScrollLinks(() => {
    const el = box.current;
    if (!el || !inner.current) return null;
    // 从页面顶部滚到头图完全离开视口：这段距离里图片下移一半，正好是 0.5 倍速
    const end = el.getBoundingClientRect().top + window.scrollY + height;
    inner.current.style.setProperty('--plx', `${Math.round(end * 0.5)}px`);
    return [[inner.current, 'parallax', 0, end]];
  }, [src, height]);
  return (
    <div ref={box} className="relative overflow-hidden rounded-[22px] bg-card" style={{ height }} data-testid="meal-hero">
      <div ref={inner} className="absolute inset-0 will-change-transform">
        {/* 缩略图很小：放大模糊作底，中间放清晰的原图 */}
        <img src={src} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl" aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-black/50" aria-hidden />
        <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.8)]">
          <Photo src={src} alt="这一餐的照片" className="h-32 w-32 rounded-2xl ring-1 ring-white/10" />
        </span>
      </div>
    </div>
  );
}
