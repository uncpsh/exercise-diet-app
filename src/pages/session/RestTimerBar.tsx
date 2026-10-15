/** 组间休息计时：基于时间戳，锁屏 / 切后台回来仍然准确；结束时震动 + 提示音 */
import { useEffect, useRef } from 'react';
import { updateSession } from '../../db';
import { useNow } from '../../hooks/useToday';
import { beep, vibrate } from '../../lib/device';
import type { Session } from '../../schema/userData';
import { Button } from '../../ui/primitives';

function mmss(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function RestTimerBar({ session }: { session: Session }) {
  const timer = session.restTimer;
  const now = useNow(250, !!timer);
  const fired = useRef<number | null>(null);
  const remaining = timer ? timer.endsAt - now : 0;
  const finished = !!timer && remaining <= 0;

  useEffect(() => {
    if (!timer || !finished || fired.current === timer.endsAt) return;
    fired.current = timer.endsAt;
    // 回到前台时如果早就结束了（超过 1 分钟），不再响
    if (Date.now() - timer.endsAt < 60_000) {
      vibrate([300, 150, 300]);
      beep();
    }
  }, [timer, finished]);

  if (!timer) return null;
  const total = timer.endsAt - timer.startedAt;
  const pct = total > 0 ? Math.min(100, Math.max(0, (1 - remaining / total) * 100)) : 100;

  return (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur" role="timer" aria-label="组间休息">
      <div className="mx-auto max-w-md px-4 py-2">
        <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div className={`h-full ${finished ? 'bg-emerald-500' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <div className="text-xs text-slate-500">{finished ? '休息结束' : '组间休息'}</div>
            <div className={`text-2xl font-bold tabular-nums ${finished ? 'text-emerald-700' : 'text-ink'}`} data-testid="rest-remaining">
              {finished ? '开始下一组' : mmss(remaining)}
            </div>
          </div>
          {!finished && (
            <Button onClick={() => updateSession(session.id, { restTimer: { ...timer, endsAt: timer.endsAt + 15_000 } })} aria-label="休息加 15 秒">
              +15 秒
            </Button>
          )}
          <Button variant={finished ? 'primary' : 'ghost'} onClick={() => updateSession(session.id, { restTimer: null })}>
            {finished ? '好' : '跳过'}
          </Button>
        </div>
      </div>
    </div>
  );
}
