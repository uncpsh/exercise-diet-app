/**
 * 换页动画：把 React Router 的 history 包一层，在 View Transition 里换路由——
 * 进入下一层页面「推入」（新页从右边滑进来，旧页往左退一点并变暗），返回「推出」（反过来）。
 * 底部几个主页面之间切换不滑动（导航胶囊自己会动）。返回时恢复离开时的滚动位置。
 * 浏览器不支持 View Transitions、或系统开了「减弱动态效果」时，就是普通的直接切换。
 */
import { UNSAFE_createBrowserHistory, type To } from 'react-router';
import { reducedMotion } from './motion';

export const history = UNSAFE_createBrowserHistory({ v5Compat: true });

type Dir = 'push' | 'pop' | 'none';

/** 底部导航对应的主页面（今天 / 某一天、计划、饮食 / 某一天的饮食、进度、设置） */
const TAB_LIKE = [/^\/$/, /^\/day\/[^/]+$/, /^\/plan$/, /^\/diet(\/[^/]+)?$/, /^\/progress$/, /^\/settings$/];
export const isTabLike = (path: string) => TAB_LIKE.some((re) => re.test(path));

const pathOf = (to: To): string => (typeof to === 'string' ? new URL(to, location.origin).pathname : (to.pathname ?? location.pathname));

/** 应用内走过的路径（只用来判断「往里走」还是「往回走」） */
const stack: string[] = [location.pathname];

function direction(target: string): Dir {
  const current = history.location.pathname;
  if (target === current) return 'none';
  if (isTabLike(current) && isTabLike(target)) return 'none';
  if (stack.length >= 2 && stack[stack.length - 2] === target) return 'pop';
  if (isTabLike(target) && !isTabLike(current)) return 'pop';
  return 'push';
}

function remember(dir: Dir, target: string, replace: boolean) {
  if (dir === 'pop') {
    stack.pop();
    if (stack[stack.length - 1] !== target) stack.push(target);
  } else if (replace) stack[stack.length - 1] = target;
  else stack.push(target);
}

// ---------------- 等 React 把新页面渲染出来 ----------------

let resolveCommit: (() => void) | null = null;
/** App 在新路由渲染完（layout effect）时调用：View Transition 这时再拍「新页面」快照 */
export function routeCommitted(): void {
  resolveCommit?.();
  resolveCommit = null;
}

type VTDocument = Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } };

function withTransition(dir: Dir, update: () => void): void {
  const doc = document as VTDocument;
  if (dir === 'none' || !doc.startViewTransition || reducedMotion()) {
    update();
    return;
  }
  const root = document.documentElement;
  root.dataset.nav = dir;
  try {
    const vt = doc.startViewTransition(
      () =>
        new Promise<void>((resolve) => {
          resolveCommit = resolve;
          update();
          setTimeout(resolve, 400); // 万一没等到渲染完成也不卡住
        }),
    );
    void vt.finished.finally(() => {
      if (root.dataset.nav === dir) delete root.dataset.nav;
    });
  } catch {
    delete root.dataset.nav;
    update();
  }
}

// ---------------- 包装 push / replace / go ----------------

const basePush = history.push.bind(history);
const baseReplace = history.replace.bind(history);
const baseGo = history.go.bind(history);

history.push = (to, state) => {
  const target = pathOf(to);
  const dir = direction(target);
  remember(dir, target, false);
  withTransition(dir, () => basePush(to, state));
};

history.replace = (to, state) => {
  const target = pathOf(to);
  // 替换通常是跳转（例如打开 App 时回到进行中的训练），只有「保存后回到上一页」这种才算返回
  const dir = direction(target) === 'pop' ? 'pop' : 'none';
  remember(dir, target, true);
  withTransition(dir, () => baseReplace(to, state));
};

let ownGo = false;
history.go = (delta) => {
  if (delta < 0) for (let i = 0; i < -delta && stack.length > 1; i++) stack.pop();
  ownGo = true;
  withTransition(delta < 0 ? 'pop' : 'push', () => baseGo(delta));
};

/**
 * 浏览器自己的前进 / 后退（例如 Safari 的边缘返回手势）：不叠加动画，只更新路径记录。
 * （history 只能有一个监听者，被 React Router 占用了，所以由 restoreScroll 在 POP 时调用）
 */
function notePop(pathname: string) {
  if (ownGo) {
    ownGo = false;
    return;
  }
  if (stack.length >= 2 && stack[stack.length - 2] === pathname) stack.pop();
  else if (stack[stack.length - 1] !== pathname) stack.push(pathname);
}

// ---------------- 滚动位置 ----------------

const scrollByKey = new Map<string, number>();
const scrollByPath = new Map<string, number>();
let current = { key: history.location.key, path: history.location.pathname };

if (typeof window !== 'undefined') {
  let raf = 0;
  window.addEventListener(
    'scroll',
    () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        scrollByKey.set(current.key, window.scrollY);
        scrollByPath.set(current.path, window.scrollY);
      });
    },
    { passive: true },
  );
}

/**
 * 新路由渲染完时调用（在 View Transition 拍新页面快照之前）：
 * 返回 → 回到离开时的位置；主页面之间切换 → 回到那个页面上次的位置；进入新页面 → 从顶部开始。
 */
export function restoreScroll(key: string, path: string, navType: 'POP' | 'PUSH' | 'REPLACE', hash = ''): void {
  const prev = current;
  current = { key, path };
  // 带 #锚点 的链接（如 /settings#program）：进入时（含直接打开这个网址）滚到那一栏，不回到顶部；返回时仍回到离开时的位置
  if (hash.length > 1 && (navType !== 'POP' || prev.key === key)) {
    scrollToAnchor(key, decodeURIComponent(hash.slice(1)));
    return;
  }
  if (prev.key === key) return;
  if (navType === 'POP') notePop(path);
  let y = 0;
  if (navType === 'POP') y = scrollByKey.get(key) ?? scrollByPath.get(path) ?? 0;
  else if (isTabLike(path) && isTabLike(prev.path)) y = scrollByPath.get(path) ?? 0;
  else if (navType === 'REPLACE' && document.documentElement.dataset.nav === 'pop') y = scrollByPath.get(path) ?? 0;
  window.scrollTo(0, y);
  if (!y) return;
  // 页面数据是异步读出来的：内容还不够高时滚不到位，接下来约 0.7 秒内每帧再试，直到到位或你自己动了
  let tries = 0;
  const target = y;
  const stopOnTouch = () => (tries = Infinity);
  window.addEventListener('touchstart', stopOnTouch, { once: true, passive: true });
  window.addEventListener('wheel', stopOnTouch, { once: true, passive: true });
  const attempt = () => {
    if (tries === Infinity || current.key !== key) return;
    if (Math.abs(window.scrollY - target) <= 2) return;
    window.scrollTo(0, target);
    if (++tries < 45) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

/** 顶部固定标题栏的高度：锚点滚到它下面一点 */
const ANCHOR_OFFSET = 76;

/** 滚到页面里 id 为 anchor 的元素。页面数据是异步读出来的，元素还没出现或位置还在变时，接下来约 0.7 秒内每帧再对一次 */
function scrollToAnchor(key: string, anchor: string): void {
  let tries = 0;
  let stopped = false;
  const stop = () => (stopped = true);
  window.addEventListener('touchstart', stop, { once: true, passive: true });
  window.addEventListener('wheel', stop, { once: true, passive: true });
  const attempt = () => {
    if (stopped || current.key !== key) return;
    const el = document.getElementById(anchor);
    if (el) {
      const target = Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - ANCHOR_OFFSET));
      if (Math.abs(window.scrollY - target) > 2) window.scrollTo(0, target);
    }
    if (++tries < 45) requestAnimationFrame(attempt);
  };
  attempt();
}
