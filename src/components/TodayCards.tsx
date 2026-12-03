/**
 * 今天页训练卡片下面的部分（SPEC 5.1）：首页只突出「饮食 / 喝水」，
 * 步数、体重、本周跳跃收成一行概览；睡眠在顶部圆环里，不再单独占一张卡片。
 * 颜色克制：深色层级 + 白 / 灰文字，不用彩色小圆点。
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { addWater, saveBodyWeight, undoLastWater } from '../db';
import { useDiet, type DietDay } from '../hooks/useDiet';
import { useWater, type WaterDay } from '../hooks/useWater';
import { useHealth, type HealthView } from '../hooks/useHealth';
import type { DayData } from '../hooks/useDayData';
import { addDays, localTimestamp } from '../lib/date';
import { StepsEditSheet } from './HealthSheets';
import { GlowBar } from './Ring';
import { useCountUp } from '../hooks/useCountUp';
import { Button, NumberInput, Sheet } from '../ui/primitives';
import { appDefaults } from '../schema/appDefaults';

const TILE = 'tile rise flex flex-col rounded-[22px] p-4';
/** 卡片依次浮现：第 i 张晚一点 */
const order = (i: number) => ({ '--i': i }) as CSSProperties;

function TileHead({ title, corner }: { title: string; corner?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-1">
      <h2 className="caps">{title}</h2>
      {corner}
    </div>
  );
}

/** 会滚动的数字：小数位和目标值一样 */
function Rolling({ value, format }: { value: number; format?: (n: number) => string }) {
  const shown = useCountUp(value, 700);
  const fmt = format ?? ((n: number) => (Number.isInteger(value) ? String(Math.round(n)) : n.toFixed(1)));
  return <>{fmt(shown)}</>;
}

function Big({ value, unit, testId, size = 'text-[40px]' }: { value: ReactNode; unit?: ReactNode; testId?: string; size?: string }) {
  return (
    <p className="mt-2 leading-none">
      <span className={`num ${size} font-bold tracking-tight text-ink`} data-testid={testId}>
        {typeof value === 'number' ? <Rolling value={value} /> : value}
      </span>
      {unit && (
        <>
          {' '}
          <span className="num text-lg text-slate-500">{unit}</span>
        </>
      )}
    </p>
  );
}

export function TodayGrid({ data, today }: { data: DayData; today: string }) {
  const diet = useDiet(data.date, data);
  const water = useWater(data.date, data);
  const health = useHealth(data.date);
  const future = data.date > today;
  const trainingDay = data.pos.status === 'in' && (data.day?.kind === 'training' || data.day?.kind === 'game');
  return (
    <div className="space-y-3" data-testid="today-grid">
      {diet && <DietSection diet={diet} data={data} future={future} />}
      {water && <WaterTile water={water} date={data.date} today={today} future={future} trainingDay={trainingDay} />}
      {diet && health && <OverviewBar data={data} diet={diet} health={health} today={today} future={future} />}
    </div>
  );
}

/** 饮食：标题右侧「记一餐」，下面热量、蛋白质两张对称的卡片 */
function DietSection({ diet, data, future }: { diet: DietDay; data: DayData; future: boolean }) {
  const navigate = useNavigate();
  const t = diet.target;
  return (
    <section className="space-y-2" aria-label="饮食">
      <div className="flex min-h-11 items-center justify-between px-1 pt-2">
        <h2 className="caps">饮食</h2>
        {t ? (
          <button
            type="button"
            disabled={future}
            onClick={() => navigate(`/diet/${data.date}/new`, { state: { from: data.pos.status === 'in' ? '/' : `/day/${data.date}` } })}
            className="press min-h-11 rounded-full px-3 text-sm font-semibold text-ink active:bg-slate-100 disabled:text-slate-500"
          >
            ＋ 记一餐
          </button>
        ) : (
          <button type="button" onClick={() => navigate(`/diet/${data.date}`)} className="press min-h-11 rounded-full px-3 text-sm font-semibold text-ink active:bg-slate-100">
            设置饮食目标 ›
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Link to={`/diet/${data.date}`} className={`${TILE} press`} style={order(5)} data-testid="ring-kcal">
          <TileHead title="热量" />
          {t ? <Big value={Math.round(diet.totals.kcal)} unit={`/ ${t.kcal}`} testId="ring-kcal-value" /> : <Big value="—" />}
          {t && <GlowBar value={Math.round(diet.totals.kcal)} target={t.kcal} label="热量进度" />}
          <p className="mt-2 text-xs text-slate-500">{t ? <span data-testid="diet-reason">{t.reason}</span> : '填个人信息后按训练负荷算目标'}</p>
        </Link>
        <Link to={`/diet/${data.date}`} className={`${TILE} press`} style={order(6)} data-testid="ring-protein">
          <TileHead title="蛋白质" />
          {t ? <Big value={Math.round(diet.totals.proteinG)} unit={`/ ${t.proteinG} g`} testId="ring-protein-value" /> : <Big value="—" />}
          {t && <GlowBar value={Math.round(diet.totals.proteinG)} target={t.proteinG} label="蛋白质进度" />}
          <p className="mt-2 text-xs text-slate-500">
            碳水 {Math.round(diet.totals.carbsG)} g · 脂肪 {Math.round(diet.totals.fatG)} g
          </p>
        </Link>
      </div>
    </section>
  );
}

function WaterTile({ water, date, today, future, trainingDay }: { water: WaterDay; date: string; today: string; future: boolean; trainingDay: boolean }) {
  const cup = water.water?.cupMl ?? 250;
  const quick = water.water?.quickAddMl ?? 500;
  const at = () => (date === today ? Date.now() : localTimestamp(date, 12));
  const target = water.target?.ml ?? null;
  const reason = water.target && water.target.extraMl > 0 ? water.target.reason : null;
  return (
    <section className={TILE} style={order(7)} data-testid="water-card">
      <Link to={`/water/${date}`} className="block">
        <TileHead title="喝水" corner={<span className="text-xs text-slate-500">详情 ›</span>} />
        <Big value={water.total} unit={target ? `/ ${target} ml` : 'ml'} testId="water-today" />
        {target && <GlowBar value={water.total} target={target} label="喝水进度" />}
        {(reason || trainingDay) && (
          <p className="mt-2 text-xs text-slate-500">
            {reason}
            {reason && trainingDay && ' · '}
            {trainingDay && <span data-testid="water-reminder">{appDefaults.water.trainingDayReminder}</span>}
          </p>
        )}
      </Link>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Button size="sm" disabled={future} className="num text-lg font-semibold" onClick={() => addWater(date, cup, at())} aria-label={`加一杯 ${cup} ml`}>
          +{cup}
        </Button>
        <Button size="sm" disabled={future} className="num text-lg font-semibold" onClick={() => addWater(date, quick, at())} aria-label={`加 ${quick} ml`}>
          +{quick}
        </Button>
        <Button size="sm" variant="ghost" disabled={!water.last} onClick={() => undoLastWater(date)}>
          撤销
        </Button>
      </div>
    </section>
  );
}

function SourceTag({ source }: { source: 'watch' | 'manual' }) {
  return source === 'manual' ? <span className="ml-1 rounded bg-slate-100 px-1 text-[11px] text-slate-500">手动</span> : null;
}

const CELL = 'press flex min-w-0 flex-col items-start px-3 py-3 text-left disabled:cursor-default';

/**
 * 低频数据收成一行：步数（已确认的做法：今天看昨天全天，下面一行今天截至上次同步）、体重、本周跳跃。
 * 每一格点开都是原来的修改弹窗 / 计划页。按钮的名字就是格子里的文字，末尾补一句「点击修改」。
 */
function OverviewBar({ data, diet, health, today, future }: { data: DayData; diet: DietDay; health: HealthView; today: string; future: boolean }) {
  const [stepsOpen, setStepsOpen] = useState(false);
  const [weightOpen, setWeightOpen] = useState(false);
  const date = data.date;
  const isToday = date === today;
  const yesterdayDate = addDays(date, -1);
  const own = health.day?.steps ?? null;
  const yesterday = health.history.find((d) => d.date === yesterdayDate)?.steps ?? null;
  const main = isToday ? (yesterday ?? null) : own;
  const fmt = (n: number) => n.toLocaleString('zh-CN');
  const weight = diet.todayWeight?.weightKg ?? null;
  const avg = diet.target?.weightSource === 'avg7' ? diet.target.weightKg : null;
  const { done, budget } = data.jumps;
  return (
    <section className="tile rise grid grid-cols-3 divide-x divide-white/[0.06] rounded-[22px]" style={order(8)} aria-label="健康概览">
      <button type="button" className={CELL} disabled={future} onClick={() => setStepsOpen(true)} data-testid="steps-edit">
        <span className="caps">{isToday ? '步数 · 昨天' : '步数'}</span>
        <span className="num mt-1 text-2xl leading-none font-bold text-ink" data-testid="steps-value">
          {main ? <Rolling value={main.count} format={(n) => fmt(Math.round(n))} /> : '—'}
        </span>
        <span className="mt-1 truncate text-[11px] text-slate-500" data-testid="steps-today">
          {isToday && (own ? `今天 ${fmt(own.count)} 步` : '今天无数据')}
          {main && <SourceTag source={main.source} />}
        </span>
        <span className="sr-only">，点击修改</span>
      </button>
      <button type="button" className={CELL} disabled={future} onClick={() => setWeightOpen(true)} data-testid="weight-edit">
        <span className="caps">体重</span>
        <span className="mt-1 leading-none">
          <span className="num text-2xl font-bold text-ink" data-testid="weight-value">
            {weight !== null ? <Rolling value={weight} /> : '—'}
          </span>
          {weight !== null && <span className="num ml-0.5 text-sm text-slate-500">kg</span>}
        </span>
        <span className="mt-1 truncate text-[11px] text-slate-500">{avg !== null ? `7 天均 ${avg.toFixed(1)}` : weight === null ? '今天没记' : ''}</span>
        <span className="sr-only">，点击修改</span>
      </button>
      {data.eff ? (
        <Link to="/plan" className={CELL} data-testid="jump-budget">
          <span className="caps">本周跳跃</span>
          <span className="mt-1 leading-none">
            <span className="num text-2xl font-bold text-ink">
              <Rolling value={done} />
            </span>
            <span className="num text-sm text-slate-500">{budget !== null ? ` / ${budget}` : ' 次'}</span>
          </span>
          <span className={`mt-1 truncate text-[11px] ${budget !== null && done > budget ? 'text-amber-700' : 'text-slate-500'}`}>
            {budget === null ? '比赛周不设预算' : done > budget ? `超出 ${done - budget} 次` : `还剩 ${budget - done} 次`}
          </span>
        </Link>
      ) : (
        <div className={CELL} aria-hidden />
      )}
      <StepsEditSheet
        open={stepsOpen}
        onClose={() => setStepsOpen(false)}
        days={isToday ? [{ date: yesterdayDate, label: '昨天', steps: yesterday }, { date, label: '今天', steps: own }] : [{ date, label: '这天', steps: own }]}
      />
      <WeightSheet open={weightOpen} onClose={() => setWeightOpen(false)} date={date} current={weight} />
    </section>
  );
}

function WeightSheet({ open, onClose, date, current }: { open: boolean; onClose: () => void; date: string; current: number | null }) {
  const [value, setValue] = useState('');
  const [openedFor, setOpenedFor] = useState(false);
  if (open && !openedFor) {
    setOpenedFor(true);
    setValue(current !== null ? String(current) : '');
  }
  if (!open && openedFor) setOpenedFor(false);
  const kg = Number(value);
  const valid = kg > 20 && kg < 300;
  return (
    <Sheet open={open} onClose={onClose} title="记录体重">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          await saveBodyWeight(date, Math.round(kg * 10) / 10);
          onClose();
        }}
      >
        <NumberInput label="体重（kg）" value={value} onChange={setValue} unit="kg" />
        <p className="text-xs text-slate-500">饮食和喝水目标用最近 7 天的平均体重，每天早上空腹称一次最准。</p>
        <Button type="submit" variant="primary" size="lg" block disabled={!valid}>
          记录
        </Button>
      </form>
    </Sheet>
  );
}
