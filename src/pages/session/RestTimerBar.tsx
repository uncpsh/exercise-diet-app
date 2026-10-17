/** 组间休息计时：基于时间戳，锁屏 / 切后台回来仍然准确；结束时震动 + 提示音 */
import { useEffect, useRef } from 'react';
import { updateSession } from '../../db';
import { useNow } from '../../hooks/useToday';
import { beep, vibrate } from '../../lib/device';
import type { Session } from '../../schema/userData';
import { Button } from '../../ui/primitives';
import { Ring } from '../../components/Ring';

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

  return (
    <div className="pb-safe sheet-in fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.06] bg-[#111419]/90 backdrop-blur-xl backdrop-saturate-150" role="timer" aria-label="组间休息">
      <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-3">
        {/* 剩余时间圆环：随时间缩短，结束时变绿 */}
        <Ring value={finished ? 1 : Math.max(0, remaining)} max={finished ? 1 : total} color={finished ? 'var(--color-green)' : 'var(--color-accent)'} size={58} stroke={6} tick={false} duration={300} ariaLabel={finished ? '休息结束' : `还剩 ${mmss(remaining)}`}>
          <span className="text-lg" aria-hidden>
            {finished ? '✓' : '⏱'}
          </span>
        </Ring>
        <div className="min-w-0 flex-1">
          <div className="caps">{finished ? '休息结束' : '组间休息'}</div>
          <div className={`num text-[34px] leading-none font-bold ${finished ? 'text-green' : 'text-ink'}`} data-testid="rest-remaining">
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
  );
}
