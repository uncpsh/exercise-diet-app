/**
 * 手势：左滑删除、长按菜单、轻提示。只动 transform 和 opacity；「减弱动态效果」时直接到位。
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { animate, reducedMotion, releaseVelocity, SPRINGS } from '../lib/motion';

// ---------------- 左滑删除 ----------------

const ACTION_W = 88;

/**
 * 左滑露出删除按钮：跟手 1:1 移动；松手时按甩出去的速度推算落点，过一半就停在展开位置，否则收回。
 * 删除按钮只是快捷方式（每一行本来就有「删除」/「修改 → 删除」），所以对读屏隐藏。
 */
export function SwipeRow({ children, onDelete, className = '' }: { children: ReactNode; onDelete: () => void; className?: string }) {
  const content = useRef<HTMLDivElement>(null);
  const action = useRef<HTMLDivElement>(null);
  const x = useRef(0);
  const stop = useRef<(() => void) | null>(null);
  const g = useRef<{ id: number; x0: number; y0: number; base: number; dir: 0 | 1 | 2; samples: [number, number][] } | null>(null);
  const moved = useRef(false);
  const justDragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const paint = (v: number) => {
    x.current = v;
    if (content.current) content.current.style.transform = Math.abs(v) > 0.05 ? `translateX(${v.toFixed(2)}px)` : '';
    const p = Math.min(1, Math.max(0, -v / ACTION_W));
    if (action.current) {
      action.current.style.opacity = String(p);
      action.current.style.transform = `scale(${(0.7 + 0.3 * p).toFixed(3)})`;
    }
  };
  const settle = (to: number, velocity = 0) => {
    stop.current?.();
    stop.current = animate(x.current, to, SPRINGS.sheet, paint, { velocity });
  };

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div ref={action} className="absolute inset-y-0 right-0 flex items-center justify-center opacity-0" style={{ width: ACTION_W }} aria-hidden>
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            settle(0);
            onDelete();
          }}
          className="press h-11 rounded-full bg-red px-4 text-sm font-semibold text-canvas"
        >
          删除
        </button>
      </div>
      <div
        ref={content}
        className="relative touch-pan-y"
        onPointerDown={(e) => {
          if ((e.target as Element).closest('input, textarea, select')) return;
          stop.current?.();
          g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base: x.current, dir: 0, samples: [[e.timeStamp, e.clientX]] };
          moved.current = false;
        }}
        onPointerMove={(e) => {
          const s = g.current;
          if (!s || e.pointerId !== s.id) return;
          const dx = e.clientX - s.x0;
          const dy = e.clientY - s.y0;
          if (s.dir === 0 && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
            s.dir = Math.abs(dx) > Math.abs(dy) ? 1 : 2;
            if (s.dir === 1) {
              try {
                content.current?.setPointerCapture(e.pointerId);
              } catch {
                /* 不支持就算了 */
              }
            }
          }
          if (s.dir !== 1) return;
          moved.current = true;
          let v = s.base + dx;
          if (v > 0) v *= 0.25; // 往右拉过头：阻尼
          else if (v < -ACTION_W) v = -ACTION_W + (v + ACTION_W) * 0.35; // 拉过删除按钮：阻尼
          s.samples.push([e.timeStamp, e.clientX]);
          if (s.samples.length > 8) s.samples.shift();
          paint(v);
        }}
        onPointerUp={() => {
          const s = g.current;
          g.current = null;
          if (!s || s.dir !== 1) return;
          justDragged.current = true; // 鼠标拖完松手还会补一个 click，这次不算
          setTimeout(() => (justDragged.current = false), 0);
          const v = releaseVelocity(s.samples);
          const projected = x.current + v * 0.12; // 按甩出的速度推算会停在哪
          settle(projected < -ACTION_W / 2 ? -ACTION_W : 0, v);
        }}
        onPointerCancel={() => {
          if (g.current?.dir === 1) settle(0);
          g.current = null;
        }}
        onClickCapture={(e) => {
          // 刚拖完的那一下点击：忽略；删除按钮露着时再点一下：收回
          if (justDragged.current) {
            e.stopPropagation();
            e.preventDefault();
            justDragged.current = false;
            return;
          }
          if (x.current !== 0 || moved.current) {
            e.stopPropagation();
            e.preventDefault();
            moved.current = false;
            settle(0);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}

// ---------------- 长按菜单 ----------------

export interface LiftItem {
  label: string;
  icon: 'edit' | 'copy' | 'trash';
  danger?: boolean;
  onSelect: () => void;
}

const HOLD_MS = 420;

/** 长按：把这些事件处理函数展开到卡片根元素上。按住时卡片先被 .press 缩到 96%，到时间后抬起弹出菜单 */
export function useLongPress(getItems: () => LiftItem[]) {
  const st = useRef({ timer: 0, x: 0, y: 0, id: -1, el: null as HTMLElement | null, fired: false });
  const clear = () => {
    clearTimeout(st.current.timer);
    st.current.timer = 0;
  };
  return {
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const s = st.current;
      clear();
      s.fired = false;
      s.x = e.clientX;
      s.y = e.clientY;
      s.id = e.pointerId;
      s.el = e.currentTarget;
      s.timer = window.setTimeout(() => {
        s.timer = 0;
        s.fired = true;
        openLift(s.el!, getItems());
      }, HOLD_MS);
    },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => {
      const s = st.current;
      if (s.timer && e.pointerId === s.id && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear, // 变成了滚动
    onClickCapture: (e: RMouseEvent) => {
      if (st.current.fired) {
        st.current.fired = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
    onContextMenu: (e: RMouseEvent) => e.preventDefault(),
  };
}

let lift: { el: HTMLElement; items: LiftItem[]; id: number } | null = null;
const liftSubs = new Set<() => void>();
const emitLift = () => liftSubs.forEach((f) => f());
function openLift(el: HTMLElement, items: LiftItem[]) {
  if (!items.length) return;
  lift = { el, items, id: Date.now() };
  emitLift();
}
function closeLift() {
  lift = null;
  emitLift();
}

/** 放在 App 里：有长按菜单时把它画在最上层 */
export function LiftHost() {
  const st = useSyncExternalStore(
    (f) => (liftSubs.add(f), () => liftSubs.delete(f)),
    () => lift,
  );
  if (!st) return null;
  return createPortal(<LiftView key={st.id} el={st.el} items={st.items} />, document.body);
}

const ICON: Record<LiftItem['icon'], string> = {
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
};

/**
 * 卡片抬起：在原位置放一份卡片的拷贝，从 96% 弹到约 103% 并移到能放下菜单的位置；背景模糊变暗；菜单从卡片下方（放不下时上方）弹出。
 */
function LiftView({ el, items }: { el: HTMLElement; items: LiftItem[] }) {
  const [closing, setClosing] = useState(false);
  const slot = useRef<HTMLDivElement>(null);
  const armed = useRef(false);

  const r = el.getBoundingClientRect();
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const top0 = 56;
  const bottom0 = vh - 24;
  const menuH = items.length * 48 + 12;
  const gap = 12;
  let scale = 1.03;
  if (h * scale > bottom0 - top0 - menuH - gap) scale = Math.max(0.45, (bottom0 - top0 - menuH - gap) / h);
  const visH = h * scale;
  let visTop = cy - visH / 2;
  let menuTop: number;
  let below = true;
  if (visTop + visH + gap + menuH <= bottom0 && visTop >= top0) menuTop = visTop + visH + gap;
  else if (visTop - gap - menuH >= top0 && visTop + visH <= bottom0) {
    below = false;
    menuTop = visTop - gap - menuH;
  } else {
    visTop = Math.min(Math.max(top0, visTop), bottom0 - menuH - gap - visH);
    menuTop = visTop + visH + gap;
  }
  const dy = visTop + visH / 2 - cy;
  const menuLeft = Math.min(Math.max(16, cx - w / 2), vw - 16 - 220);

  useLayoutEffect(() => {
    const clone = el.cloneNode(true) as HTMLElement;
    clone.classList.remove('press', 'rise');
    clone.style.margin = '0';
    clone.style.width = `${w}px`;
    clone.style.height = `${h}px`;
    clone.style.pointerEvents = 'none';
    clone.removeAttribute('id');
    clone.removeAttribute('data-testid');
    clone.querySelectorAll('[data-testid]').forEach((n) => n.removeAttribute('data-testid'));
    slot.current!.appendChild(clone);
    el.style.visibility = 'hidden';
    // 手指还按着：松手那一下产生的点击不算
    const arm = () => setTimeout(() => (armed.current = true), 60);
    window.addEventListener('pointerup', arm, { once: true, capture: true });
    const t = setTimeout(() => (armed.current = true), 900);
    return () => {
      el.style.visibility = '';
      clearTimeout(t);
      window.removeEventListener('pointerup', arm, { capture: true });
    };
  }, [el, w, h]);

  const finish = (fn?: () => void) => {
    if (closing || !armed.current) return;
    setClosing(true);
    setTimeout(
      () => {
        closeLift();
        fn?.();
      },
      reducedMotion() ? 0 : 200,
    );
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && ((armed.current = true), finish());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className={`lift ${closing ? 'closing' : ''}`}>
      <div className="lift-scrim fixed inset-0 z-[60] bg-black/45 backdrop-blur-md" onClick={() => finish()} aria-hidden />
      <div
        className="lift-card fixed z-[61] origin-center"
        style={{ left: cx - w / 2, top: cy - h / 2, width: w, height: h, ['--dy' as string]: `${dy}px`, ['--lift' as string]: scale }}
        onClick={() => finish()}
        aria-hidden
      >
        {/* 抬起的卡片放在一块深色托盘上，和页面分开 */}
        <div ref={slot} className="rounded-[20px] bg-[#1a1e24] shadow-[0_24px_60px_-12px_rgb(0_0_0/0.9)] ring-1 ring-white/[0.08]" />
      </div>
      <div
        role="menu"
        aria-label="操作"
        className="lift-menu fixed z-[61] w-[220px] divide-y divide-white/[0.06] overflow-hidden rounded-2xl bg-[#1d2128] py-1.5 shadow-[0_16px_40px_-8px_rgb(0_0_0/0.8)] ring-1 ring-white/[0.08]"
        style={{ left: menuLeft, top: menuTop, transformOrigin: below ? 'top left' : 'bottom left' }}
      >
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            onClick={() => finish(it.onSelect)}
            className={`flex h-12 w-full items-center gap-3 px-4 text-left text-[16px] active:bg-white/[0.06] ${it.danger ? 'text-red' : 'text-ink'}`}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={ICON[it.icon]} />
            </svg>
            <span className="flex-1">{it.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------- 轻提示 ----------------

let toastState: { id: number; text: string } | null = null;
const toastSubs = new Set<() => void>();
let toastTimer = 0;
export function toast(text: string, ms = 1800) {
  clearTimeout(toastTimer);
  toastState = { id: Date.now(), text };
  toastSubs.forEach((f) => f());
  toastTimer = window.setTimeout(() => {
    toastState = null;
    toastSubs.forEach((f) => f());
  }, ms);
}

export function ToastHost() {
  const t = useSyncExternalStore(
    (f) => (toastSubs.add(f), () => toastSubs.delete(f)),
    () => toastState,
  );
  if (!t) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 84px)' }}>
      <div key={t.id} role="status" className="toast-in rounded-full bg-[#262a31] px-4 py-2.5 text-sm font-medium text-ink shadow-[0_12px_32px_-8px_rgb(0_0_0/0.8)] ring-1 ring-white/[0.08]">
        {t.text}
      </div>
    </div>,
    document.body,
  );
}

/** 复制文字到剪贴板，并给一句提示 */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制');
  } catch {
    toast('复制失败');
  }
}
