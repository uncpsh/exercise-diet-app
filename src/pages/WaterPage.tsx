/** 喝水详情（SPEC 第 7 节）：快速加量、撤销、修改或删除某一次 */
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { addWater, deleteWater, undoLastWater, updateWater } from '../db';
import { useToday } from '../hooks/useToday';
import { useDayData } from '../hooks/useDayData';
import { useWater } from '../hooks/useWater';
import { isValidIsoDate, localTimestamp, monthDayLabel, weekdayLabel } from '../lib/date';
import { clockTime } from '../domain/health';
import type { WaterLog } from '../schema/userData';
import { Button, Card, Field, NumberInput, Sheet } from '../ui/primitives';
import { RollNum } from '../components/RollNum';

export function WaterPage() {
  const params = useParams();
  const navigate = useNavigate();
  const today = useToday();
  const date = params.date && isValidIsoDate(params.date) ? params.date : today;
  const data = useDayData(date, today);
  const w = useWater(date, data);
  const [custom, setCustom] = useState('');
  const [editing, setEditing] = useState<WaterLog | null>(null);
  const at = () => (date === today ? Date.now() : localTimestamp(date, 12));

  const target = w?.target?.ml ?? null;
  const pct = target ? Math.min(100, ((w?.total ?? 0) / target) * 100) : 0;
  const customMl = Number(custom);
  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="flex items-center gap-2 pt-4">
        <button type="button" onClick={() => navigate(-1)} className="press min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
          ‹
        </button>
        <h1 className="text-2xl font-bold text-ink">
          喝水
          <span className="ml-2 text-base font-medium text-slate-500">
            {monthDayLabel(date)} {weekdayLabel(date)}
          </span>
        </h1>
      </header>

      {w && (
        <Card className="space-y-3">
          <p className="tabular-nums" data-testid="water-total">
            <span className="num text-5xl font-bold text-ink">
              <RollNum k={`water:${date}`} value={w.total} />
            </span>
            <span className="ml-1 text-slate-500">{target ? `/ ${target} ml` : 'ml'}</span>
          </p>
          {target && (
            <div className="h-3 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-label="喝水进度" aria-valuemin={0} aria-valuemax={target} aria-valuenow={w.total}>
              <div className="h-full rounded-full bg-[var(--viz-series-1)]" style={{ width: `${pct}%` }} />
            </div>
          )}
          <p className="text-sm text-slate-600" data-testid="water-reason">
            {w.target ? `体重 ${w.target.weightKg.toFixed(1)} kg × ${w.water?.mlPerKg} ml · ${w.target.reason}` : '在设置里填个人信息后显示每日目标'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" size="lg" onClick={() => addWater(date, w.water?.cupMl ?? 250, at())}>
              +{w.water?.cupMl ?? 250} ml
            </Button>
            <Button variant="primary" size="lg" onClick={() => addWater(date, w.water?.quickAddMl ?? 500, at())}>
              +{w.water?.quickAddMl ?? 500} ml
            </Button>
          </div>
          <div className="flex gap-2">
            <NumberInput label="自定义毫升" value={custom} onChange={setCustom} unit="ml" className="flex-1" />
            <Button
              disabled={!(customMl > 0 && customMl <= 3000)}
              onClick={async () => {
                await addWater(date, customMl, at());
                setCustom('');
              }}
            >
              加入
            </Button>
          </div>
          <Button block variant="ghost" disabled={!w.last} onClick={() => undoLastWater(date)}>
            撤销最后一次{w.last ? `（${w.last.ml} ml）` : ''}
          </Button>
        </Card>
      )}

      {w && w.logs.length > 0 && (
        <Card>
          <h2 className="mb-1 font-semibold text-ink">记录</h2>
          <ul className="divide-y divide-slate-100" aria-label="喝水记录">
            {w.logs.map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => setEditing(l)} className="press flex min-h-12 w-full items-center justify-between text-left" data-testid="water-row">
                  <span className="tabular-nums text-slate-600">{clockTime(l.at)}</span>
                  <span className="font-semibold tabular-nums text-ink">{l.ml} ml</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <WaterEditSheet log={editing} date={date} onClose={() => setEditing(null)} />
    </main>
  );
}

function WaterEditSheet({ log, date, onClose }: { log: WaterLog | null; date: string; onClose: () => void }) {
  const [ml, setMl] = useState('');
  const [time, setTime] = useState('');
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (log && openFor !== log.id) {
    setOpenFor(log.id);
    setMl(String(log.ml));
    setTime(clockTime(log.at));
  }
  const n = Number(ml);
  const valid = n > 0 && n <= 3000 && /^\d{2}:\d{2}$/.test(time);
  return (
    <Sheet open={!!log} onClose={() => (setOpenFor(null), onClose())} title="修改这一次">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="毫升">
            <NumberInput label="毫升" value={ml} onChange={setMl} unit="ml" />
          </Field>
          <Field label="时间">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="时间" className="min-h-11 w-full rounded-xl bg-white px-3 font-semibold tabular-nums ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent" />
          </Field>
        </div>
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!valid}
          onClick={async () => {
            const [h, m] = time.split(':').map(Number);
            await updateWater(log!.id, { ml: Math.round(n), at: localTimestamp(date, h!, m!) });
            setOpenFor(null);
            onClose();
          }}
        >
          保存
        </Button>
        <Button
          variant="danger"
          block
          onClick={async () => {
            await deleteWater(log!.id);
            setOpenFor(null);
            onClose();
          }}
        >
          删除这一次
        </Button>
      </div>
    </Sheet>
  );
}
