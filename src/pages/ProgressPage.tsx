/** 进度：力量动作重量趋势、每周总负荷、体重趋势、睡眠与手表趋势（SPEC 4.8 / 8.3） */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { program } from '../data/program';
import { addDays, fromDayNumber, shortDate, toDayNumber, weekdayLabel } from '../lib/date';
import { weeklyLoads } from '../domain/stats';
import type { HealthDaily, Session, SetLog } from '../schema/userData';
import { appDefaults } from '../schema/appDefaults';
import { Legend, LineChart, StackedColumns } from '../components/charts';
import { Button, Card, ColorChip } from '../ui/primitives';
import { useToday } from '../hooks/useToday';
import { LargeTitle } from '../components/LargeTitle';
import { Skeleton } from '../components/Skeleton';

interface ExerciseHistory {
  exerciseId: string;
  sessions: { session: Session | undefined; sessionId: string; date: string; logs: SetLog[]; maxWeight: number | null }[];
}

function useStrengthHistory() {
  return useLiveQuery(async () => {
    const ids = Object.entries(program.exercises)
      .filter(([, e]) => e.type === 'strength')
      .map(([id]) => id);
    const [logs, sessions] = await Promise.all([db.setLogs.where('exerciseId').anyOf(ids).toArray(), db.sessions.toArray()]);
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const result = new Map<string, ExerciseHistory>();
    const groups = new Map<string, SetLog[]>();
    for (const l of logs.filter((x) => x.completed)) groups.set(`${l.exerciseId}|${l.sessionId}`, [...(groups.get(`${l.exerciseId}|${l.sessionId}`) ?? []), l]);
    for (const [key, list] of groups) {
      const [exerciseId, sessionId] = key.split('|') as [string, string];
      const session = byId.get(sessionId);
      const weights = list.map((l) => l.weightKg).filter((w): w is number => w !== null && w > 0);
      const entry = { session, sessionId, date: session?.date ?? list[0]!.date, logs: list.sort((a, b) => a.setIndex - b.setIndex || a.side.localeCompare(b.side)), maxWeight: weights.length ? Math.max(...weights) : null };
      const h = result.get(exerciseId) ?? { exerciseId, sessions: [] };
      h.sessions.push(entry);
      result.set(exerciseId, h);
    }
    for (const h of result.values()) h.sessions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.session?.startedAt ?? 0) - (b.session?.startedAt ?? 0)));
    return [...result.values()].sort((a, b) => ids.indexOf(a.exerciseId) - ids.indexOf(b.exerciseId));
  });
}

export function ProgressPage() {
  const history = useStrengthHistory();
  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="pt-4">
        <LargeTitle title="进度" />
      </header>
      <WeeklyLoadCard />
      <section className="space-y-2">
        <h2 className="px-1 font-semibold text-ink">力量动作</h2>
        {history === undefined && <ChartSkeleton title="" />}
        {history && history.length === 0 && <Card><p className="text-sm text-slate-500">还没有力量记录。练完第一次后，这里会显示每个动作每次训练的最大重量。</p></Card>}
        {history?.map((h) => <ExerciseCard key={h.exerciseId} history={h} />)}
      </section>
      <BodyWeightCard />
      <HealthTrendsCard />
    </main>
  );
}

function ExerciseCard({ history }: { history: ExerciseHistory }) {
  const ex = program.exercises[history.exerciseId]!;
  const points = history.sessions.filter((s) => s.maxWeight !== null).map((s) => ({ x: toDayNumber(s.date), y: s.maxWeight! }));
  const last = history.sessions[history.sessions.length - 1]!;
  return (
    <Link to={`/progress/${history.exerciseId}`} className="press tile block rounded-[22px] p-4">
      <div className="flex items-baseline justify-between">
        <span className="font-semibold text-ink">{ex.name}</span>
        <span className="text-sm text-slate-500">
          {ex.isBodyweight ? `上次 ${setsText(last.logs, ex.perSide)}` : last.maxWeight !== null ? `最近 ${last.maxWeight} kg` : ''} ›
        </span>
      </div>
      {points.length > 0 && !ex.isBodyweight ? (
        <div className="mt-2">
          <LineChart series={[{ key: 'w', label: '最大重量', color: 'var(--viz-series-1)', kind: 'line', points }]} xLabel={(x) => shortDate(fromDayNumber(x))} unit="kg" height={120} ariaLabel={`${ex.name}每次训练的最大重量`} />
        </div>
      ) : (
        <p className="mt-1 text-xs text-slate-500">{history.sessions.length} 次记录</p>
      )}
    </Link>
  );
}

function setsText(logs: SetLog[], perSide: boolean): string {
  const bySet = new Map<number, SetLog[]>();
  for (const l of logs) bySet.set(l.setIndex, [...(bySet.get(l.setIndex) ?? []), l]);
  const reps = [...bySet.values()].map((set) => Math.min(...set.map((l) => l.reps ?? l.durationSec ?? 0)));
  const same = reps.every((r) => r === reps[0]);
  return `${reps.length}×${same ? reps[0] : reps.join('/')}${perSide ? '/侧' : ''}`;
}

export function ExerciseHistoryPage() {
  const { exerciseId } = useParams();
  const navigate = useNavigate();
  const history = useStrengthHistory();
  const ex = exerciseId ? program.exercises[exerciseId] : undefined;
  const h = history?.find((x) => x.exerciseId === exerciseId);
  if (!ex) return <main className="p-4">没有这个动作。</main>;
  const points = (h?.sessions ?? []).filter((s) => s.maxWeight !== null).map((s) => ({ x: toDayNumber(s.date), y: s.maxWeight! }));
  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="flex items-center gap-2 pt-4">
        <button type="button" onClick={() => navigate('/progress')} className="press min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
          ‹
        </button>
        <h1 className="text-xl font-bold text-ink">{ex.name}</h1>
      </header>
      {points.length > 0 && !ex.isBodyweight && (
        <Card>
          <p className="mb-2 text-sm text-slate-500">每次训练的最大重量（kg）</p>
          <LineChart series={[{ key: 'w', label: '最大重量', color: 'var(--viz-series-1)', kind: 'line', points }]} xLabel={(x) => shortDate(fromDayNumber(x))} unit="kg" ariaLabel={`${ex.name}重量趋势`} />
        </Card>
      )}
      <Card>
        <h2 className="mb-1 font-semibold text-ink">历史记录</h2>
        <p className="mb-2 text-xs text-slate-500">点一次训练可以修改或删除记录，进阶建议会自动重新计算。</p>
        <ul className="divide-y divide-slate-100">
          {[...(h?.sessions ?? [])].reverse().map((s) => {
            const rpe = [...s.logs].reverse().find((l) => l.rpe !== null)?.rpe;
            return (
              <li key={s.sessionId}>
                <Link to={`/session/${s.sessionId}`} className="flex min-h-14 items-center justify-between gap-2 py-2">
                  <span>
                    <span className="block text-sm font-medium">
                      {shortDate(s.date)} {weekdayLabel(s.date)}
                      {s.session && <span className="ml-1 text-xs text-slate-500">W{s.session.week}</span>}
                    </span>
                    <span className="block text-sm text-slate-600 tabular-nums">
                      {!ex.isBodyweight && s.maxWeight !== null ? `${s.maxWeight} kg × ` : ''}
                      {setsText(s.logs, ex.perSide)}
                      {rpe ? ` · 末组 RPE ${rpe}` : ''}
                    </span>
                  </span>
                  {s.logs[0] && <ColorChip color={s.logs[0].readiness} />}
                </Link>
              </li>
            );
          })}
        </ul>
        {!h && <p className="text-sm text-slate-500">还没有记录。</p>}
      </Card>
    </main>
  );
}

/** 图表第一次读数据时的骨架：标题 + 一块和图差不多高的占位 */
function ChartSkeleton({ title }: { title: string }) {
  return (
    <Card className="space-y-3">
      {title && <h2 className="font-semibold text-ink">{title}</h2>}
      <Skeleton className="h-40 w-full" label={`${title || '图表'}加载中`} />
    </Card>
  );
}

function WeeklyLoadCard() {
  const [table, setTable] = useState(false);
  const today = useToday();
  const data = useLiveQuery(async () => ({ sessions: await db.sessions.toArray(), basketball: await db.basketballLogs.toArray() }));
  if (!data) return <ChartSkeleton title="每周总负荷" />;
  const loads = weeklyLoads(program, data.sessions, data.basketball);
  const current = program.weeks.findIndex((w) => today >= w.startDate && today <= addDays(w.startDate, 6));
  const highlight = current >= 0 ? current : loads.length - 1;
  const total = loads.reduce((s, w) => s + w.training + w.basketball, 0);
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">每周总负荷</h2>
        <Button size="sm" variant="ghost" onClick={() => setTable((v) => !v)} aria-pressed={table}>
          {table ? '看图' : '表格'}
        </Button>
      </div>
      <p className="text-xs text-slate-500">负荷 = 分钟 × RPE（训练用 session RPE）</p>
      <Legend
        items={[
          { label: '训练', color: 'var(--viz-series-1)', kind: 'bar' },
          { label: '篮球', color: 'var(--viz-series-2)', kind: 'bar' },
        ]}
      />
      {table ? (
        <table className="w-full text-sm tabular-nums">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="py-1 text-left font-normal">周</th>
              <th className="text-right font-normal">训练</th>
              <th className="text-right font-normal">篮球</th>
              <th className="text-right font-normal">合计</th>
            </tr>
          </thead>
          <tbody>
            {loads.map((w) => (
              <tr key={w.week} className="border-t border-slate-100">
                <td className="py-1.5">W{w.week}</td>
                <td className="text-right">{w.training}</td>
                <td className="text-right">{w.basketball}</td>
                <td className="text-right font-semibold">{w.training + w.basketball}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : total === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">还没有训练或篮球记录。</p>
      ) : (
        <StackedColumns
          categories={loads.map((w) => `W${w.week}`)}
          series={[
            { key: 'training', label: '训练', color: 'var(--viz-series-1)', values: loads.map((w) => w.training) },
            { key: 'basketball', label: '篮球', color: 'var(--viz-series-2)', values: loads.map((w) => w.basketball) },
          ]}
          highlight={highlight}
          ariaLabel="每周总负荷，训练和篮球堆叠"
        />
      )}
    </Card>
  );
}

function BodyWeightCard() {
  const weights = useLiveQuery(() => db.bodyWeights.orderBy('date').toArray());
  if (!weights) return <ChartSkeleton title="体重" />;
  const daily = weights.map((w) => ({ x: toDayNumber(w.date), y: w.weightKg }));
  const avg = weights.map((w) => {
    const from = addDays(w.date, -6);
    const win = weights.filter((x) => x.date >= from && x.date <= w.date);
    return { x: toDayNumber(w.date), y: Math.round((win.reduce((s, x) => s + x.weightKg, 0) / win.length) * 10) / 10 };
  });
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold text-ink">体重</h2>
      {weights.length === 0 ? (
        <p className="text-sm text-slate-500">还没有体重记录。在今天页可以快速记体重。</p>
      ) : (
        <>
          <Legend
            items={[
              { label: '7 天平均', color: 'var(--viz-series-1)', kind: 'line' },
              { label: '每日', color: 'var(--viz-series-1-soft)', kind: 'dot' },
            ]}
          />
          <LineChart
            series={[
              { key: 'daily', label: '每日', color: 'var(--viz-series-1-soft)', kind: 'dots', points: daily },
              { key: 'avg', label: '7 天平均', color: 'var(--viz-series-1)', kind: 'line', points: avg },
            ]}
            xLabel={(x) => shortDate(fromDayNumber(x))}
            unit="kg"
            ariaLabel="体重趋势和 7 天平均"
          />
        </>
      )}
    </Card>
  );
}

/** 睡眠、静息心率、HRV 最近 30 天（SPEC 8.3）。三个量单位不同，分成三张小图，不共用 y 轴 */
function HealthTrendsCard() {
  const today = useToday();
  const days = useLiveQuery(() => db.healthDaily.where('date').between(addDays(today, -(appDefaults.health.trendDays - 1)), today, true, true).toArray(), [today]);
  if (!days) return <ChartSkeleton title="睡眠与手表" />;
  const pts = (pick: (d: HealthDaily) => number | null | undefined) =>
    days.flatMap((d) => {
      const y = pick(d);
      return y === null || y === undefined ? [] : [{ x: toDayNumber(d.date), y }];
    });
  const charts = [
    { key: 'sleep', title: '睡眠', unit: '小时', points: pts((d) => (d.sleep ? Math.round((d.sleep.minutes / 60) * 10) / 10 : null)) },
    { key: 'rhr', title: '静息心率', unit: '次/分', points: pts((d) => d.restingHr?.bpm) },
    { key: 'hrv', title: 'HRV', unit: 'ms', points: pts((d) => d.hrv?.ms) },
  ];
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold text-ink">睡眠与手表（最近 {appDefaults.health.trendDays} 天）</h2>
      {charts.every((c) => c.points.length === 0) ? (
        <p className="text-sm text-slate-500">还没有数据。在设置里填同步令牌并设置 iPhone 快捷指令后，这里会显示睡眠、静息心率和 HRV 的趋势；也可以在今天页手动填睡眠。</p>
      ) : (
        charts.map((c) => (
          <div key={c.key}>
            <h3 className="text-sm font-medium text-slate-600">
              {c.title}（{c.unit}）
            </h3>
            {c.points.length === 0 ? (
              <p className="py-2 text-xs text-slate-500">没有数据</p>
            ) : (
              <LineChart series={[{ key: c.key, label: c.title, color: 'var(--viz-series-1)', kind: 'line', points: c.points }]} xLabel={(x) => shortDate(fromDayNumber(x))} unit={c.unit} height={120} ariaLabel={`最近 30 天${c.title}趋势`} />
            )}
          </div>
        ))
      )}
    </Card>
  );
}
