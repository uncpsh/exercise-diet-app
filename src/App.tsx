import { useEffect, useLayoutEffect, useRef } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router';
import { activeSession, ensureSettings } from './db';
import { BasketballProvider } from './components/BasketballSheet';
import { DayPage } from './pages/DayPage';
import { SessionPage } from './pages/session/SessionPage';
import { PlanPage } from './pages/PlanPage';
import { ProgressPage, ExerciseHistoryPage } from './pages/ProgressPage';
import { SettingsPage } from './pages/SettingsPage';
import { DietPage } from './pages/DietPage';
import { EditMealPage, NewMealPage } from './pages/MealPages';
import { SyncHelpPage } from './pages/SyncHelpPage';
import { WaterPage } from './pages/WaterPage';
import { syncHealth } from './lib/healthSync';
import { animate, reducedMotion, SPRINGS } from './lib/motion';
import { restoreScroll, routeCommitted } from './lib/router';
import { LiftHost, ToastHost } from './components/Gestures';

const NAV = [
  { to: '/', label: '今天', icon: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z' },
  { to: '/plan', label: '计划', icon: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4' },
  { to: '/diet', label: '饮食', icon: 'M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 2-2 6 0 8v10' },
  { to: '/progress', label: '进度', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { to: '/settings', label: '设置', icon: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1' },
];

/**
 * 底部导航。选中态是一枚胶囊，两条边各由一根弹簧驱动：前沿先出发，后沿晚约 70ms、弹簧更软，
 * 所以中途胶囊会像水滴一样拉长、同时压扁约 7%，到位后再收拢。只改 transform（平移 + 缩放），不改宽度。
 */
function BottomNav() {
  const location = useLocation();
  const navRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const st = useRef({ l: 0, r: 0, rest: 1, ready: false, stop: [] as (() => void)[] });

  useLayoutEffect(() => {
    const navEl = navRef.current;
    const pill = pillRef.current;
    if (!navEl || !pill) return;
    const s = st.current;
    const paint = () => {
      const w = Math.max(8, s.r - s.l);
      const stretch = Math.max(0, w - s.rest) / s.rest; // 静止时 0，跨过一整格约 1
      const sy = 1 - 0.07 * Math.min(1, stretch);
      pill.style.transform = `translateX(${s.l.toFixed(2)}px) scaleX(${(w / s.rest).toFixed(4)}) scaleY(${sy.toFixed(4)})`;
    };
    const place = (animateIt: boolean) => {
      const active = navEl.querySelector<HTMLElement>('a[aria-current="page"]');
      s.stop.forEach((f) => f());
      s.stop = [];
      pill.style.opacity = active ? '1' : '0';
      if (!active) return;
      const nr = navEl.getBoundingClientRect();
      const br = active.getBoundingClientRect();
      const inset = 8;
      const L = br.left - nr.left + inset;
      const R = br.right - nr.left - inset;
      s.rest = R - L;
      pill.style.width = `${s.rest}px`; // 静止宽度只在布局时设一次，动画只改 transform
      if (!animateIt || !s.ready || reducedMotion()) {
        s.l = L;
        s.r = R;
        s.ready = true;
        paint();
        return;
      }
      const goingRight = L > s.l;
      const lead: 'l' | 'r' = goingRight ? 'r' : 'l';
      const trail: 'l' | 'r' = goingRight ? 'l' : 'r';
      const target = { l: L, r: R };
      s.stop.push(animate(s[lead], target[lead], SPRINGS.nav, (x) => ((s[lead] = x), paint())));
      const t = window.setTimeout(() => {
        s.stop.push(animate(s[trail], target[trail], SPRINGS.navTrail, (x) => ((s[trail] = x), paint())));
      }, 70);
      s.stop.push(() => clearTimeout(t));
    };
    place(true);
    const onResize = () => place(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [location.pathname]);

  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-hair/[0.06] bg-canvas/80 backdrop-blur-xl backdrop-saturate-150" aria-label="主导航">
      <div ref={navRef} className="relative mx-auto grid max-w-md grid-cols-5">
        <span
          ref={pillRef}
          className="pointer-events-none absolute top-1.5 left-0 h-[calc(100%-12px)] origin-left rounded-full bg-hair/[0.09] opacity-0 ring-1 ring-hair/[0.06] ring-inset will-change-transform"
          aria-hidden
        />
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) => `press relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${isActive ? 'font-semibold text-ink' : 'text-slate-500'}`}
          >
            {({ isActive }) => (
              <>
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={isActive ? 2.1 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d={n.icon} />
                </svg>
                {n.label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

/** 打开 App 时如果有进行中的训练，直接回到训练页 */
function useResumeActiveSession() {
  const navigate = useNavigate();
  const location = useLocation();
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    void ensureSettings();
    if (location.pathname !== '/') return;
    void activeSession().then((s) => {
      if (s) navigate(`/session/${s.id}`, { replace: true });
    });
  }, [location.pathname, navigate]);
}

/** 打开 App 和回到前台时拉取手表数据（没填令牌时什么都不做） */
function useHealthAutoSync() {
  useEffect(() => {
    void syncHealth();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncHealth();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, []);
}

/** 新页面渲染完：先放好滚动位置，再让换页动画拍新页面的快照 */
function useRouteCommit() {
  const location = useLocation();
  const navType = useNavigationType();
  useLayoutEffect(() => {
    restoreScroll(location.key, location.pathname, navType, location.hash);
    routeCommitted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);
}

export default function App() {
  useResumeActiveSession();
  useHealthAutoSync();
  useRouteCommit();
  const location = useLocation();
  // 训练中和记一餐时隐藏底部导航，减少误触
  const inSession = location.pathname.startsWith('/session/') || location.pathname.startsWith('/meal/') || location.pathname.endsWith('/new');
  return (
    <BasketballProvider>
      {/* 底部留出导航栏高度 + 安全区域，最下面的卡片不会被导航栏挡住 */}
      <div className="mx-auto min-h-dvh max-w-md" style={inSession ? undefined : { paddingBottom: 'calc(env(safe-area-inset-bottom) + 96px)' }}>
        {/* 换到另一个页面时整页淡入上推；同一页面里切日期不重播 */}
        <div key={location.pathname.split('/')[1] ?? ''} className="page-enter">
          <Routes>
            <Route path="/" element={<DayPage />} />
            <Route path="/day/:date" element={<DayPage />} />
            <Route path="/session/:id" element={<SessionPage />} />
            <Route path="/plan" element={<PlanPage />} />
            <Route path="/diet" element={<DietPage />} />
            <Route path="/diet/:date" element={<DietPage />} />
            <Route path="/diet/:date/new" element={<NewMealPage />} />
            <Route path="/meal/:id" element={<EditMealPage />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="/progress/:exerciseId" element={<ExerciseHistoryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/water/:date" element={<WaterPage />} />
            <Route path="/help/sync" element={<SyncHelpPage />} />
            <Route path="*" element={<DayPage />} />
          </Routes>
        </div>
      </div>
      {!inSession && (
        <>
          <BottomNav />
        </>
      )}
      <LiftHost />
      <ToastHost />
    </BasketballProvider>
  );
}
