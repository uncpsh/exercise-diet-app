/** 手动挪训练日：把本周其他训练日挪到这一天（SPEC 4.1） */
import { useState } from 'react';
import { moveDay } from '../db';
import type { MoveCandidate } from '../domain/calendar';
import { shortDate, weekdayLabel, type IsoDate } from '../lib/date';
import { Button, Sheet } from '../ui/primitives';

export function MoveDaySheet({
  open,
  onClose,
  targetDate,
  week,
  candidates,
}: {
  open: boolean;
  onClose: () => void;
  targetDate: IsoDate;
  week: number;
  candidates: MoveCandidate[];
}) {
  const [warn, setWarn] = useState<MoveCandidate | null>(null);

  async function doMove(c: MoveCandidate) {
    await moveDay(week, c.dayId, c.fromDate, targetDate);
    setWarn(null);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={warn ? '连续两天高负荷' : '改练本周其他训练日'}>
      {warn ? (
        <div className="space-y-4">
          <p className="text-slate-700">
            把 {warn.day.label}（{warn.day.title}）挪到{weekdayLabel(targetDate)}，会和相邻一天连成两天高负荷。仍然要挪吗？
          </p>
          <Button variant="primary" size="lg" block onClick={() => doMove(warn)}>
            仍然挪过来
          </Button>
          <Button block onClick={() => setWarn(null)}>
            再想想
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-500">计划原则是不补课；这里只是把本周还没做的训练日换到今天，原日期会显示「已挪走」。</p>
          {candidates.length === 0 && <p className="text-slate-500">本周没有可以挪的训练日。</p>}
          <ul className="space-y-2">
            {candidates.map((c) => (
              <li key={c.fromDate}>
                <button
                  type="button"
                  disabled={!!c.disabledReason}
                  onClick={() => (c.consecutiveHigh ? setWarn(c) : doMove(c))}
                  className="flex min-h-14 w-full items-center justify-between rounded-xl bg-white px-4 text-left ring-1 ring-slate-200 active:bg-slate-50 disabled:bg-slate-50 disabled:text-slate-400"
                >
                  <span>
                    <span className="font-semibold">{c.day.label}</span>
                    <span className="ml-2 text-sm">{c.day.title}</span>
                    <span className="block text-xs text-slate-500">
                      原定 {shortDate(c.fromDate)} {weekdayLabel(c.fromDate)}
                    </span>
                  </span>
                  <span className="text-sm">{c.disabledReason ?? (c.consecutiveHigh ? '连续高负荷' : '')}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Sheet>
  );
}
