import { useEffect, useRef } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { activeSession, ensureSettings } from './db';
import { BasketballProvider, useBasketballSheet } from './components/BasketballSheet';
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

const NAV = [
  { to: '/', label: '今天', icon: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z' },
  { to: '/plan', label: '计划', icon: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4' },
  { to: '/diet', label: '饮食', icon: 'M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 2-2 6 0 8v10' },
  { to: '/progress', label: '进度', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { to: '/settings', label: '设置', icon: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1' },
];

function BottomNav() {
  return (
    <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur" aria-label="主导航">
      <div className="mx-auto grid max-w-md grid-cols-5">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${isActive ? 'font-semibold text-ink' : 'text-slate-500'}`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={n.icon} />
            </svg>
            {n.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

function BasketballFab() {
  const open = useBasketballSheet();
  return (
    <button
      type="button"
      onClick={() => open()}
      className="fixed right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-ball px-4 font-medium text-white shadow-lg active:brightness-95"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 72px)' }}
    >
      <span aria-hidden className="text-xl">🏀</span>
      记篮球
    </button>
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

export default function App() {
  useResumeActiveSession();
  useHealthAutoSync();
  const location = useLocation();
  // 训练中和记一餐时隐藏底部导航，减少误触
  const inSession = location.pathname.startsWith('/session/') || location.pathname.startsWith('/meal/') || location.pathname.endsWith('/new');
  return (
    <BasketballProvider>
      <div className={`mx-auto min-h-dvh max-w-md ${inSession ? '' : 'pb-36'}`}>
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
      {!inSession && (
        <>
          {/* 饮食页底部有自己的快捷栏，不放篮球按钮 */}
          {!/^\/(diet|water|help)/.test(location.pathname) && <BasketballFab />}
          <BottomNav />
        </>
      )}
    </BasketballProvider>
  );
}
