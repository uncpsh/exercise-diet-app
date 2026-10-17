/**
 * 今天页的卡片网格（SPEC 5.1）：热量、蛋白质、喝水、睡眠、步数、体重、本周跳跃预算。
 * 每张卡片一个大号数字 + 一个小标签，点卡片进入详情或修改。
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { addWater, saveBodyWeight, undoLastWater } from '../db';
import { useDiet, type DietDay } from '../hooks/useDiet';
import { useWater, type WaterDay } from '../hooks/useWater';
import { useHealth, type HealthView } from '../hooks/useHealth';
import type { DayData } from '../hooks/useDayData';
import { addDays, localTimestamp } from '../lib/date';
import { clockTime, localDateOfMs } from '../domain/health';
import { SleepEditSheet, StepsEditSheet } from './HealthSheets';
import { GlowBar, Ring } from './Ring';
import { useCountUp } from '../hooks/useCountUp';
import { Button, NumberInput, Sheet } from '../ui/primitives';

const TILE = 'tile rise flex flex-col rounded-[22px] p-4';
/** 卡片依次浮现：第 i 张晚一点 */
const order = (i: number) => ({ '--i': i }) as CSSProperties;

/** 卡片标题：前面一个发光小圆点，颜色就是这项指标的颜色 */
function TileHead({ title, color, corner }: { title: string; color?: string; corner?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-1">
      <h2 className="caps flex items-center gap-1.5">
        {color && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} aria-hidden />}
        {title}
      </h2>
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

function Big({ value, unit, testId }: { value: ReactNode; unit?: ReactNode; testId?: string }) {
  return (
    <p className="mt-2 leading-none">
      <span className="num text-[40px] font-bold tracking-tight text-ink" data-testid={testId}>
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

/** 小圆环（卡片右上角）：超过目标也只是满环 */
function MiniRing({ value, target, label, unit, color }: { value: number; target: number; label: string; unit: string; color: string }) {
  return <Ring value={value} max={target} color={color} size={46} stroke={5} tick={false} ariaLabel={`${label} ${Math.round(value)} / ${target} ${unit}`} />;
}

export function TodayGrid({ data, today }: { data: DayData; today: string }) {
  const diet = useDiet(data.date, data);
  const water = useWater(data.date, data);
  const health = useHealth(data.date);
  const future = data.date > today;
  return (
    <div className="grid grid-cols-2 gap-3" data-testid="today-grid">
      {diet && <KcalTile diet={diet} data={data} future={future} />}
      {diet && <ProteinTile diet={diet} date={data.date} />}
      {water && <WaterTile water={water} date={data.date} today={today} future={future} />}
      {health && <SleepTile health={health} date={data.date} today={today} future={future} />}
      {health && <StepsTile health={health} date={data.date} today={today} future={future} />}
      {diet && <WeightTile diet={diet} date={data.date} future={future} />}
      {data.eff && <JumpTile data={data} />}
    </div>
  );
}

function KcalTile({ diet, data, future }: { diet: DietDay; data: DayData; future: boolean }) {
  const navigate = useNavigate();
  const t = diet.target;
  return (
    <section className={TILE} style={order(5)} data-testid="ring-kcal">
      <Link to={`/diet/${data.date}`} className="flex-1">
        <TileHead title="热量" color="var(--color-kcal)" corner={t && <MiniRing value={diet.totals.kcal} target={t.kcal} label="热量" unit="kcal" color="var(--color-kcal)" />} />
        {t ? (
          <>
            <Big value={Math.round(diet.totals.kcal)} unit={`/ ${t.kcal}`} testId="ring-kcal-value" />
            <p className="mt-1 text-xs text-slate-500">
              <span data-testid="diet-reason">{t.reason}</span>
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-slate-600">填个人信息后按训练负荷算目标 ›</p>
        )}
      </Link>
      {t ? (
        <Button size="sm" variant="primary" className="mt-3" disabled={future} onClick={() => navigate(`/diet/${data.date}/new`, { state: { from: data.pos.status === 'in' ? '/' : `/day/${data.date}` } })}>
          记一餐
        </Button>
      ) : (
        <Button size="sm" variant="primary" className="mt-3" onClick={() => navigate(`/diet/${data.date}`)}>
          设置饮食目标
        </Button>
      )}
    </section>
  );
}

function ProteinTile({ diet, date }: { diet: DietDay; date: string }) {
  const t = diet.target;
  return (
    <Link to={`/diet/${date}`} className={`${TILE} press`} style={order(6)} data-testid="ring-protein">
      <TileHead title="蛋白质" color="var(--color-protein)" corner={t && <MiniRing value={diet.totals.proteinG} target={t.proteinG} label="蛋白质" unit="g" color="var(--color-protein)" />} />
      {t ? <Big value={Math.round(diet.totals.proteinG)} unit={`/ ${t.proteinG} g`} testId="ring-protein-value" /> : <Big value="—" />}
      <p className="mt-auto pt-2 text-xs text-slate-500">
        碳水 {Math.round(diet.totals.carbsG)} g · 脂肪 {Math.round(diet.totals.fatG)} g
      </p>
    </Link>
  );
}

const WATER_BTN = 'num !bg-water/15 text-lg !font-semibold !text-water !ring-water/30 active:!bg-water/25';

function WaterTile({ water, date, today, future }: { water: WaterDay; date: string; today: string; future: boolean }) {
  const cup = water.water?.cupMl ?? 250;
  const quick = water.water?.quickAddMl ?? 500;
  const at = () => (date === today ? Date.now() : localTimestamp(date, 12));
  const target = water.target?.ml ?? null;
  return (
    <section className={`${TILE} col-span-2`} style={order(7)} data-testid="water-card">
      <Link to={`/water/${date}`} className="block">
        <TileHead title="喝水" color="var(--color-water)" corner={<span className="text-xs text-slate-500">详情 ›</span>} />
        <Big value={water.total} unit={target ? `/ ${target} ml` : 'ml'} testId="water-today" />
        {target && <GlowBar value={water.total} target={target} label="喝水进度" color="var(--color-water)" />}
        {water.target && water.target.extraMl > 0 && <p className="mt-1 text-xs text-slate-500">{water.target.reason}</p>}
      </Link>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Button size="sm" disabled={future} className={WATER_BTN} onClick={() => addWater(date, cup, at())} aria-label={`加一杯 ${cup} ml`}>
          +{cup}
        </Button>
        <Button size="sm" disabled={future} className={WATER_BTN} onClick={() => addWater(date, quick, at())} aria-label={`加 ${quick} ml`}>
          +{quick}
        </Button>
        <Button size="sm" disabled={!water.last} onClick={() => undoLastWater(date)}>
          撤销
        </Button>
      </div>
    </section>
  );
}

/** 卡片角落的同步状态：今天收到过数据 → 「上次同步 7:05」；否则「今日未同步」+ 帮助链接，不显示错误 */
function SyncCorner({ health, date, today }: { health: HealthView; date: string; today: string }) {
  if (date !== today) return null;
  const last = health.sync?.lastReceivedAt ?? null;
  if (last !== null && localDateOfMs(last) === today) {
    return (
      <span className="text-[11px] text-slate-500 tabular-nums" data-testid="sync-corner">
        上次同步 {clockTime(last)}
      </span>
    );
  }
  return (
    <span className="text-[11px] text-slate-500" data-testid="sync-corner">
      今日未同步
    </span>
  );
}

function SourceTag({ source }: { source: 'watch' | 'manual' }) {
  return source === 'manual' ? <span className="ml-1 rounded bg-slate-100 px-1 text-[11px] text-slate-500">手动</span> : null;
}

// 睡眠、步数、体重卡片整张是一个按钮：按钮的名字就是卡片上的文字（读屏和眼睛看到的一致），末尾补一句「点击修改」
function SleepTile({ health, date, today, future }: { health: HealthView; date: string; today: string; future: boolean }) {
  const [open, setOpen] = useState(false);
  const s = health.day?.sleep ?? null;
  const notSynced = date === today && !(health.sync?.lastReceivedAt && localDateOfMs(health.sync.lastReceivedAt) === today);
  return (
    <section className={TILE} style={order(8)} data-testid="sleep-card">
      <button type="button" className="flex flex-1 flex-col justify-start text-left disabled:cursor-default" disabled={future} onClick={() => setOpen(true)} data-testid="sleep-edit">
        <TileHead title="睡眠" color="var(--color-sleep)" corner={<SyncCorner health={health} date={date} today={today} />} />
        {s ? (
          <>
            <p className="mt-2 leading-none text-ink" data-testid="sleep-value">
              <span className="num text-[40px] font-bold">{Math.floor(s.minutes / 60)}</span>
              <span className="mx-0.5 text-sm text-slate-500">小时</span>
              <span className="num text-[40px] font-bold">{s.minutes % 60}</span>
              <span className="ml-0.5 text-sm text-slate-500">分</span>
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {clockTime(s.start)}–{clockTime(s.end)}
              <SourceTag source={s.source} />
            </p>
          </>
        ) : (
          <>
            <Big value="—" />
            <p className="mt-1 text-xs text-slate-500">{future ? '还没到这一天' : '点这里手动填'}</p>
          </>
        )}
        <span className="sr-only">，点击修改</span>
      </button>
      {notSynced && (
        <Link to="/help/sync" className="mt-2 text-xs font-medium text-accent underline underline-offset-2">
          手动同步帮助
        </Link>
      )}
      <SleepEditSheet open={open} onClose={() => setOpen(false)} date={date} sleep={s} />
    </section>
  );
}

/**
 * 步数卡片（已确认的做法）：看今天时以「昨天全天」为大号数字，下面一行是今天截至上次同步的步数
 * （早上同步时今天才走几百步，昨天的全天总数更有参考价值）。看过去某天时就是那天的总数。
 */
function StepsTile({ health, date, today, future }: { health: HealthView; date: string; today: string; future: boolean }) {
  const [open, setOpen] = useState(false);
  const yesterdayDate = addDays(date, -1);
  const own = health.day?.steps ?? null;
  const yesterday = health.history.find((d) => d.date === yesterdayDate)?.steps ?? null;
  const isToday = date === today;
  const main = isToday ? (yesterday ?? null) : own;
  const fmt = (n: number) => n.toLocaleString('zh-CN');
  return (
    <section className={TILE} style={order(9)} data-testid="steps-card">
      <button
        type="button"
        className="flex flex-1 flex-col justify-start text-left disabled:cursor-default"
        disabled={future}
        onClick={() => setOpen(true)}
        data-testid="steps-edit"
      >
        <TileHead title="步数" color="var(--color-steps)" corner={<SyncCorner health={health} date={date} today={today} />} />
        <Big value={main ? <Rolling value={main.count} format={(n) => fmt(Math.round(n))} /> : '—'} testId="steps-value" />
        {isToday && <p className="mt-1 text-xs font-medium text-slate-600">昨天全天</p>}
        <p className="mt-0.5 text-xs text-slate-500 tabular-nums" data-testid="steps-today">
          {isToday && (own ? `今天${own.source === 'watch' ? `截至 ${clockTime(own.asOf)}` : ''} ${fmt(own.count)} 步` : '今天还没有数据')}
          {main && <SourceTag source={main.source} />}
        </p>
        <span className="sr-only">，点击修改</span>
      </button>
      <StepsEditSheet
        open={open}
        onClose={() => setOpen(false)}
        days={isToday ? [{ date: yesterdayDate, label: '昨天', steps: yesterday }, { date, label: '今天', steps: own }] : [{ date, label: '这天', steps: own }]}
      />
    </section>
  );
}

function WeightTile({ diet, date, future }: { diet: DietDay; date: string; future: boolean }) {
  const [open, setOpen] = useState(false);
  const current = diet.todayWeight?.weightKg ?? null;
  const avg = diet.target?.weightSource === 'avg7' ? diet.target.weightKg : null;
  return (
    <section className={TILE} style={order(10)} data-testid="weight-card">
      <button type="button" className="flex flex-1 flex-col justify-start text-left disabled:cursor-default" disabled={future} onClick={() => setOpen(true)} data-testid="weight-edit">
        <TileHead title="体重" color="var(--color-slate-700)" />
        <Big value={current ?? '—'} unit={current !== null ? 'kg' : undefined} testId="weight-value" />
        <p className="mt-1 text-xs text-slate-500">{avg !== null ? `7 天平均 ${avg.toFixed(1)} kg` : current === null ? '今天还没记' : ''}</p>
        <span className="sr-only">，点击修改</span>
      </button>
      <WeightSheet open={open} onClose={() => setOpen(false)} date={date} current={current} />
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

function JumpTile({ data }: { data: DayData }) {
  const { done, budget } = data.jumps;
  return (
    <Link to="/plan" className={`${TILE} press`} style={order(11)} data-testid="jump-budget">
      <TileHead title="本周跳跃" color="var(--color-train)" />
      <Big value={done} unit={budget !== null ? `/ ${budget}` : '次'} />
      {budget !== null ? <GlowBar value={done} target={budget} label="本周跳跃预算" color={done > budget ? 'var(--color-yellow)' : 'var(--color-train)'} /> : <p className="mt-1 text-xs text-slate-500">比赛周不设预算</p>}
      {budget !== null && done > budget && <p className="mt-1 text-xs text-amber-700">已超出 {done - budget} 次，后面的独立跳跃少做一些</p>}
    </Link>
  );
}
