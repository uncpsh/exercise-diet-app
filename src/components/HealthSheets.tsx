/** 手动填 / 修改睡眠和步数（SPEC 8.3）：手动改过的那项之后的同步不会覆盖 */
import { useEffect, useState } from 'react';
import { clearHealthMetric, saveManualSleep, saveManualSteps } from '../db';
import { syncHealth } from '../lib/healthSync';
import { clockTime, formatDuration, manualSleep } from '../domain/health';
import type { HealthDaily } from '../schema/userData';
import type { IsoDate } from '../lib/date';
import { Button, Field, NumberInput, Sheet } from '../ui/primitives';

const TIME_INPUT = 'min-h-12 w-full rounded-xl bg-white px-3 text-lg font-semibold tabular-nums ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent';

export function SleepEditSheet({ open, onClose, date, sleep }: { open: boolean; onClose: () => void; date: IsoDate; sleep: HealthDaily['sleep'] }) {
  const [bed, setBed] = useState('23:00');
  const [wake, setWake] = useState('07:00');
  useEffect(() => {
    if (!open) return;
    setBed(sleep ? clockTime(sleep.start) : '23:00');
    setWake(sleep ? clockTime(sleep.end) : '07:00');
  }, [open, sleep]);
  let preview: string | null = null;
  try {
    preview = formatDuration(manualSleep(date, bed, wake, 0).minutes);
  } catch {
    preview = null;
  }
  return (
    <Sheet open={open} onClose={onClose} title={sleep ? '修改昨晚睡眠' : '填写昨晚睡眠'}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="入睡时间">
            <input type="time" value={bed} onChange={(e) => setBed(e.target.value)} className={TIME_INPUT} aria-label="入睡时间" />
          </Field>
          <Field label="起床时间">
            <input type="time" value={wake} onChange={(e) => setWake(e.target.value)} className={TIME_INPUT} aria-label="起床时间" />
          </Field>
        </div>
        <p className="text-sm text-slate-600" data-testid="sleep-preview">
          {preview ? `睡了 ${preview}` : '填入睡和起床时间'}
          <span className="block text-xs text-slate-500">手动填的按整段算（不扣除夜里醒来），之后同步不会覆盖。</span>
        </p>
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!preview}
          onClick={async () => {
            await saveManualSleep(date, bed, wake);
            onClose();
          }}
        >
          保存
        </Button>
        {sleep?.source === 'manual' && (
          <Button
            block
            variant="ghost"
            onClick={async () => {
              await clearHealthMetric(date, 'sleep');
              onClose();
              void syncHealth({ force: true, since: date });
            }}
          >
            改回手表数据
          </Button>
        )}
      </div>
    </Sheet>
  );
}

export interface StepsDay {
  date: IsoDate;
  label: string;
  steps: HealthDaily['steps'];
}

/** 可以同时改昨天和今天；只保存改动过的那天 */
export function StepsEditSheet({ open, onClose, days }: { open: boolean; onClose: () => void; days: StepsDay[] }) {
  const [values, setValues] = useState<string[]>([]);
  useEffect(() => {
    if (open) setValues(days.map((d) => (d.steps ? String(d.steps.count) : '')));
    // 只在打开时取一次当前值
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const parsed = values.map((v) => (v === '' ? null : Number(v)));
  const valid = parsed.every((n) => n === null || (Number.isFinite(n) && n >= 0 && n < 200_000));
  const changed = days.filter((d, i) => parsed[i] !== null && parsed[i] !== d.steps?.count);
  return (
    <Sheet open={open} onClose={onClose} title="步数">
      <div className="space-y-4">
        {days.map((d, i) => (
          <div key={d.date} className="space-y-2">
            <Field label={`${d.label}的步数`}>
              <NumberInput label={`${d.label}的步数`} value={values[i] ?? ''} onChange={(v) => setValues((xs) => xs.map((x, j) => (j === i ? v : x)))} unit="步" />
            </Field>
            {d.steps?.source === 'manual' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  await clearHealthMetric(d.date, 'steps');
                  onClose();
                  void syncHealth({ force: true, since: d.date });
                }}
              >
                {d.label}改回手表数据
              </Button>
            )}
          </div>
        ))}
        <p className="text-xs text-slate-500">手动改过的那天，之后的同步不会覆盖。</p>
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!valid || changed.length === 0}
          onClick={async () => {
            for (const d of changed) await saveManualSteps(d.date, parsed[days.indexOf(d)]!);
            onClose();
          }}
        >
          保存
        </Button>
      </div>
    </Sheet>
  );
}
