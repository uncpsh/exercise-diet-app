/**
 * 饮食页（SPEC 6 / 第 9 节）：顶部一周日期条；中间大圆环「还可以吃多少千卡」，左右是已摄入和目标；
 * 下面蛋白质进度和碳水脂肪；按餐次列出记录，每个餐次可以直接「+」；底部固定快捷栏（拍照 / 文字 / 扫码 / 搜索 / 复用）。
 * 布局参考 ref/ 的思路，颜色和样式用我们自己的。
 */
import { Link, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteMeal } from '../db';
import { copyText, useLongPress } from '../components/Gestures';
import { useToday } from '../hooks/useToday';
import { useDayData } from '../hooks/useDayData';
import { useDiet, type DietDay } from '../hooks/useDiet';
import { addDays, isValidIsoDate, parseIsoDate, weekdayIndex } from '../lib/date';
import { itemTotals, MEAL_LABEL, MEAL_ORDER } from '../domain/diet';
import { setPendingPhoto } from '../lib/foodData';
import { ProfileForm } from '../components/ProfileForm';
import { Button, Card } from '../ui/primitives';
import { GlowBar, Ring } from '../components/Ring';
import { LargeTitle } from '../components/LargeTitle';
import { RollNum } from '../components/RollNum';
import { Photo } from '../components/Skeleton';
import type { Meal } from '../schema/userData';

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

export function DietPage() {
  const params = useParams();
  const today = useToday();
  const navigate = useNavigate();
  const date = params.date && isValidIsoDate(params.date) ? params.date : today;
  const day = useDayData(date, today);
  const diet = useDiet(date, day);
  const go = (d: string) => navigate(d === today ? '/diet' : `/diet/${d}`);
  const newMeal = (query = '') => navigate(`/diet/${date}/new${query}`, { state: { from: date === today ? '/diet' : `/diet/${date}` } });
  const p = parseIsoDate(date)!;

  return (
    <main className="space-y-4 px-4 pt-safe" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 150px)' }}>
      <header className="flex items-center justify-between pt-4">
        <LargeTitle title="饮食" />
        <label className="relative flex min-h-11 items-center gap-1 rounded-xl px-3 text-sm text-slate-600 ring-1 ring-slate-200">
          {p.y} 年 {p.m} 月
          <span aria-hidden>▾</span>
          <input type="date" value={date} aria-label="切换日期" onChange={(e) => e.target.value && go(e.target.value)} className="absolute inset-0 opacity-0" />
        </label>
      </header>

      <WeekStrip date={date} today={today} onPick={go} />

      {diet && !diet.settings?.profile && (
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold text-ink">先设置饮食目标</h2>
          <p className="text-sm text-slate-600">只追踪热量和蛋白质两个数。目标会跟着当天训练负荷变化，之后在设置里可以改。</p>
          <ProfileForm initial={null} submitLabel="开始记录饮食" />
        </Card>
      )}

      {diet?.target && <BigRing diet={diet} date={date} />}

      {diet?.settings?.profile && (
        <>
          <Button variant="primary" size="lg" block onClick={() => newMeal()}>
            记一餐
          </Button>
          {MEAL_ORDER.map((type) => (
            <MealSection key={type} type={type} meals={diet.meals.filter((m) => m.mealType === type)} onAdd={() => newMeal(`?meal=${type}`)} />
          ))}
          <QuickBar
            onPhoto={(file) => {
              setPendingPhoto(file);
              newMeal();
            }}
            onMethod={(m) => newMeal(`?method=${m}`)}
          />
        </>
      )}
    </main>
  );
}

function WeekStrip({ date, today, onPick }: { date: string; today: string; onPick: (d: string) => void }) {
  const start = addDays(date, -weekdayIndex(date));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const logged = useLiveQuery(async () => new Set((await db.meals.where('date').between(start, days[6]!, true, true).toArray()).map((m) => m.date)), [start]);
  return (
    <nav className="flex items-center gap-1" aria-label="选择日期">
      <button type="button" onClick={() => onPick(addDays(start, -7))} className="press min-h-14 w-8 shrink-0 text-xl text-slate-500" aria-label="上一周">
        ‹
      </button>
      <div className="grid flex-1 grid-cols-7 gap-1">
        {days.map((d, i) => {
          const selected = d === date;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPick(d)}
              aria-pressed={selected}
              aria-label={`${parseIsoDate(d)!.m}月${parseIsoDate(d)!.d}日`}
              className={`press flex min-h-14 flex-col items-center justify-center rounded-2xl text-xs ${selected ? 'bg-ink text-white shadow-[0_6px_20px_-6px_rgb(241_244_248/0.45)]' : 'bg-white text-slate-600 ring-1 ring-white/[0.06]'}`}
            >
              <span className={selected ? 'text-white/80' : 'text-slate-500'}>{d === today ? '今' : WEEK[i]}</span>
              <span className="num text-xl leading-tight font-semibold">{parseIsoDate(d)!.d}</span>
              <span className={`mt-0.5 h-1 w-1 rounded-full ${logged?.has(d) ? (selected ? 'bg-white' : 'bg-accent') : 'bg-transparent'}`} aria-hidden />
            </button>
          );
        })}
      </div>
      <button type="button" onClick={() => onPick(addDays(start, 7))} className="press min-h-14 w-8 shrink-0 text-xl text-slate-500" aria-label="下一周">
        ›
      </button>
    </nav>
  );
}

/** 大圆环：还可以吃多少千卡（超过目标也只是满环，写「比目标多」，不用红色） */
function BigRing({ diet, date }: { diet: DietDay; date: string }) {
  const t = diet.target!;
  const eaten = diet.totals.kcal;
  const left = t.kcal - eaten;
  return (
    <Card className="space-y-4" i={1}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
        <div className="text-center">
          <div className="caps">已摄入</div>
          <div className="num mt-1 text-3xl font-bold text-ink" data-testid="diet-eaten">
            <RollNum k={`kcal:${date}`} value={Math.round(eaten)} />
          </div>
          <div className="text-xs text-slate-500">千卡</div>
        </div>
        <div data-testid="diet-ring">
          <Ring value={eaten} max={t.kcal} size={188} stroke={10} ariaLabel={`还可以吃 ${Math.max(0, left)} 千卡，目标 ${t.kcal}`}>
            <span className="text-xs text-slate-500">{left >= 0 ? '还可以吃' : '比目标多'}</span>
            <span className="num text-[52px] leading-none font-bold text-ink" data-testid="diet-left">
              <RollNum k={`left:${date}`} value={Math.round(Math.abs(left))} />
            </span>
            <span className="text-xs text-slate-500">千卡</span>
          </Ring>
        </div>
        <div className="text-center">
          <div className="caps">目标</div>
          <div className="num mt-1 text-3xl font-bold text-ink" data-testid="diet-target">
            {t.kcal}
          </div>
          <div className="text-xs text-slate-500">千卡</div>
        </div>
      </div>
      <p className="text-center text-sm text-slate-600" data-testid="diet-reason">
        {t.reason}
      </p>
      <div className="space-y-1">
        <div className="flex items-baseline justify-between text-sm">
          <span className="caps">蛋白质</span>
          <span className="num text-lg text-slate-700" data-testid="diet-protein">
            {diet.totals.proteinG} / {t.proteinG} g
          </span>
        </div>
        <GlowBar value={diet.totals.proteinG} target={t.proteinG} label="蛋白质进度" className="mt-1" />
        <div className="flex gap-4 pt-1 text-xs text-slate-500">
          <span>碳水 {diet.totals.carbsG} g</span>
          <span>脂肪 {diet.totals.fatG} g</span>
        </div>
      </div>
    </Card>
  );
}

function MealSection({ type, meals, onAdd }: { type: Meal['mealType']; meals: Meal[]; onAdd: () => void }) {
  const kcal = meals.reduce((s, m) => s + itemTotals(m.items).kcal, 0);
  return (
    <section className="tile rounded-[22px]" aria-label={MEAL_LABEL[type]}>
      <div className="flex items-center justify-between px-4 pt-2">
        <h2 className="font-semibold text-ink">
          {MEAL_LABEL[type]}
          {kcal > 0 && <span className="num ml-2 text-base font-normal text-slate-500">{kcal} 千卡</span>}
        </h2>
        <button type="button" onClick={onAdd} className="press -mr-1 flex h-9 w-9 items-center justify-center rounded-full bg-accent/15 text-2xl leading-none text-accent ring-1 ring-accent/25" aria-label={`记${MEAL_LABEL[type]}`}>
          +
        </button>
      </div>
      {meals.length === 0 ? (
        <p className="px-4 pb-3 text-sm text-slate-500">还没记</p>
      ) : (
        <ul className="divide-y divide-slate-100 px-2 pb-2">
          {meals.map((m) => (
            <li key={m.id}>
              <MealRow meal={m} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 一餐：点开编辑；长按弹出 编辑 / 复制 / 删除（都是原有功能） */
function MealRow({ meal }: { meal: Meal }) {
  const navigate = useNavigate();
  const t = itemTotals(meal.items);
  const longPress = useLongPress(() => [
    { label: '编辑', icon: 'edit', onSelect: () => navigate(`/meal/${meal.id}`) },
    {
      label: '复制',
      icon: 'copy',
      onSelect: () => void copyText(`${meal.date} ${MEAL_LABEL[meal.mealType]}：${meal.items.map((i) => (i.portion ? `${i.name}（${i.portion}）` : i.name)).join('、')}，共 ${t.kcal} 千卡，蛋白质 ${t.proteinG} g`),
    },
    {
      label: '删除',
      icon: 'trash',
      danger: true,
      onSelect: () => {
        if (confirm('删除这一餐？不能撤销。')) void deleteMeal(meal.id);
      },
    },
  ]);
  return (
    <Link to={`/meal/${meal.id}`} className="press flex items-center gap-3 rounded-xl p-2 active:bg-slate-50" data-testid="meal-row" {...longPress}>
      {meal.thumbnail ? (
        <Photo src={meal.thumbnail} className="h-12 w-12 shrink-0 rounded-xl" />
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-lg" aria-hidden>
          🍽
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-ink">
          {meal.isFavorite && <span aria-label="已收藏">★ </span>}
          {meal.items.map((i) => i.name).join('、')}
        </span>
        <span className="block text-sm text-slate-500 tabular-nums">
          {t.kcal} 千卡 · 蛋白质 {t.proteinG} g
        </span>
      </span>
      <span className="text-slate-500">›</span>
    </Link>
  );
}

/** 底部固定快捷栏（在底部导航上方） */
function QuickBar({ onPhoto, onMethod }: { onPhoto: (f: File) => void; onMethod: (m: 'text' | 'scan' | 'search' | 'reuse') => void }) {
  const item = 'press flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-xs text-slate-700 active:bg-slate-100';
  return (
    <div className="fixed inset-x-0 z-30 border-t border-white/[0.06] bg-canvas/80 backdrop-blur-xl backdrop-saturate-150" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 57px)' }}>
      <div className="mx-auto grid max-w-md grid-cols-5 gap-1 px-2 py-1" role="toolbar" aria-label="快捷记录">
        <label className={`${item} cursor-pointer`}>
          <span className="text-xl" aria-hidden>
            📷
          </span>
          拍照
          <input type="file" accept="image/*" capture="environment" className="hidden" aria-label="快捷拍照" data-testid="quick-photo" onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />
        </label>
        {(
          [
            ['text', '✍️', '文字'],
            ['scan', '▦', '扫码'],
            ['search', '🔍', '搜索'],
            ['reuse', '♻️', '复用'],
          ] as const
        ).map(([m, icon, text]) => (
          <button key={m} type="button" className={item} onClick={() => onMethod(m)} aria-label={`快捷${text}`}>
            <span className="text-xl" aria-hidden>
              {icon}
            </span>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
