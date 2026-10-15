/** 饮食页：按天查看每餐、当天合计 vs 目标，可切换日期（SPEC 5 / 第 6 节） */
import { Link, useNavigate, useParams } from 'react-router';
import { useToday } from '../hooks/useToday';
import { useDayData } from '../hooks/useDayData';
import { useDiet } from '../hooks/useDiet';
import { addDays, isValidIsoDate, monthDayLabel, weekdayLabel } from '../lib/date';
import { itemTotals, MEAL_LABEL, MEAL_ORDER } from '../domain/diet';
import { ProfileForm } from '../components/ProfileForm';
import { TargetRings } from '../components/DietSummaryCard';
import { Button, Card } from '../ui/primitives';

export function DietPage() {
  const params = useParams();
  const today = useToday();
  const navigate = useNavigate();
  const date = params.date && isValidIsoDate(params.date) ? params.date : today;
  const day = useDayData(date, today);
  const diet = useDiet(date, day);
  const go = (d: string) => navigate(d === today ? '/diet' : `/diet/${d}`);

  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="flex items-center justify-between gap-2 pt-4">
        <Button size="sm" variant="ghost" aria-label="前一天" onClick={() => go(addDays(date, -1))}>
          ‹
        </Button>
        <label className="relative flex-1 text-center">
          <span className="text-xl font-bold text-ink">{date === today ? '今天' : monthDayLabel(date)}</span>
          <span className="ml-2 text-sm text-slate-500">{weekdayLabel(date)}</span>
          <input type="date" value={date} aria-label="切换日期" onChange={(e) => e.target.value && go(e.target.value)} className="absolute inset-0 opacity-0" />
        </label>
        <Button size="sm" variant="ghost" aria-label="后一天" onClick={() => go(addDays(date, 1))}>
          ›
        </Button>
      </header>

      {diet && !diet.settings?.profile && (
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold text-ink">先设置饮食目标</h2>
          <p className="text-sm text-slate-600">只追踪热量和蛋白质两个数。目标会跟着当天训练负荷变化，之后在设置里可以改。</p>
          <ProfileForm initial={null} submitLabel="开始记录饮食" />
        </Card>
      )}

      {diet?.target && (
        <Card className="space-y-2">
          <TargetRings diet={diet} />
        </Card>
      )}

      {diet?.settings?.profile && (
        <>
          <Button variant="primary" size="lg" block onClick={() => navigate(`/diet/${date}/new`, { state: { from: date === today ? '/diet' : `/diet/${date}` } })}>
            记一餐
          </Button>
          {MEAL_ORDER.map((type) => {
            const meals = diet.meals.filter((m) => m.mealType === type);
            if (meals.length === 0) return null;
            return (
              <section key={type} className="space-y-2">
                <h2 className="px-1 text-sm font-semibold text-slate-600">{MEAL_LABEL[type]}</h2>
                {meals.map((m) => {
                  const t = itemTotals(m.items);
                  return (
                    <Link key={m.id} to={`/meal/${m.id}`} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200/70 active:bg-slate-50" data-testid="meal-row">
                      {m.thumbnail ? (
                        <img src={m.thumbnail} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                      ) : (
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xl" aria-hidden>
                          🍽
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink">
                          {m.isFavorite && <span aria-label="已收藏">★ </span>}
                          {m.items.map((i) => i.name).join('、')}
                        </span>
                        <span className="block text-sm text-slate-500 tabular-nums">
                          {t.kcal} kcal · 蛋白质 {t.proteinG} g
                        </span>
                      </span>
                      <span className="text-slate-400">›</span>
                    </Link>
                  );
                })}
              </section>
            );
          })}
          {diet.meals.length === 0 && <p className="py-4 text-center text-sm text-slate-500">这天还没有记录。可以随时补记。</p>}
        </>
      )}
    </main>
  );
}
