/** 今天页的饮食进度：热量、蛋白质两个环 + 目标原因 + 快速记体重（SPEC 4.1 / 5.2 / 5.4） */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { saveBodyWeight } from '../db';
import { useDiet, type DietDay } from '../hooks/useDiet';
import type { DayData } from '../hooks/useDayData';
import { Button, Card, NumberInput } from '../ui/primitives';

/** 进度环：超过目标也只是满环，不显示「超标」红色 */
export function Ring({ value, target, label, unit, testId }: { value: number; target: number; label: string; unit: string; testId?: string }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = target > 0 ? Math.min(1, value / target) : 0;
  return (
    <div className="flex flex-col items-center" data-testid={testId}>
      <div className="relative h-24 w-24">
        <svg viewBox="0 0 80 80" className="h-24 w-24 -rotate-90" role="img" aria-label={`${label} ${value} / ${target} ${unit}`}>
          <circle cx="40" cy="40" r={r} fill="none" stroke="#cde2fb" strokeWidth="8" />
          <circle cx="40" cy="40" r={r} fill="none" stroke="#2a78d6" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg leading-tight font-bold text-ink" data-testid={testId && `${testId}-value`}>
            {Math.round(value)}
          </span>
          <span className="text-[11px] text-slate-500">/ {target}</span>
        </div>
      </div>
      <span className="mt-1 text-sm text-slate-600">
        {label}（{unit}）
      </span>
    </div>
  );
}

export function TargetRings({ diet }: { diet: DietDay }) {
  const t = diet.target!;
  const left = t.kcal - diet.totals.kcal;
  return (
    <>
      <div className="flex justify-around">
        <Ring value={diet.totals.kcal} target={t.kcal} label="热量" unit="kcal" testId="ring-kcal" />
        <Ring value={diet.totals.proteinG} target={t.proteinG} label="蛋白质" unit="g" testId="ring-protein" />
      </div>
      <p className="text-center text-sm text-slate-600" data-testid="diet-reason">
        {t.reason}
      </p>
      <p className="text-center text-xs text-slate-500">
        {left >= 0 ? `还差 ${left} kcal` : `比目标多 ${-left} kcal`} · 碳水 {diet.totals.carbsG} g · 脂肪 {diet.totals.fatG} g
      </p>
    </>
  );
}

export function DietSummaryCard({ data }: { data: DayData }) {
  const diet = useDiet(data.date, data);
  const navigate = useNavigate();
  if (!diet) return null;
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">饮食</h2>
        <Link to={`/diet/${data.date}`} className="min-h-11 content-center text-sm text-slate-500">
          查看 ›
        </Link>
      </div>
      {diet.target ? (
        <TargetRings diet={diet} />
      ) : (
        <p className="text-sm text-slate-600">填一下性别、年龄、身高、体重和目标，就能按训练负荷算出每天的热量和蛋白质目标。</p>
      )}
      <div className="grid grid-cols-1 gap-2">
        {diet.target ? (
          <Button variant="primary" block onClick={() => navigate(`/diet/${data.date}/new`, { state: { from: data.pos.status === 'in' ? '/' : `/day/${data.date}` } })}>
            记一餐
          </Button>
        ) : (
          <Button variant="primary" block onClick={() => navigate(`/diet/${data.date}`)}>
            设置饮食目标
          </Button>
        )}
      </div>
      <WeightRow date={data.date} current={diet.todayWeight?.weightKg ?? null} />
    </Card>
  );
}

function WeightRow({ date, current }: { date: string; current: number | null }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  if (current !== null && !editing) {
    return (
      <div className="flex min-h-11 items-center justify-between border-t border-slate-100 pt-2 text-sm">
        <span className="text-slate-600">
          体重 <span className="font-semibold text-ink">{current} kg</span>
        </span>
        <Button size="sm" variant="ghost" onClick={() => (setValue(String(current)), setEditing(true))}>
          修改
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex items-center gap-2 border-t border-slate-100 pt-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const kg = Number(value);
        if (!(kg > 20 && kg < 300)) return;
        await saveBodyWeight(date, Math.round(kg * 10) / 10);
        setEditing(false);
      }}
    >
      <span className="shrink-0 text-sm text-slate-600">体重</span>
      <NumberInput label="体重（kg）" value={value} onChange={setValue} unit="kg" className="flex-1" />
      <Button type="submit" disabled={!(Number(value) > 20)}>
        记录
      </Button>
    </form>
  );
}
