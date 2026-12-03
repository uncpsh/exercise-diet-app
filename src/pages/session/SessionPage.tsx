/** 一次训练：状态检查 → 热身 → 逐个动作记录 → 结束（SPEC 4.2–4.4） */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { program } from '../../data/program';
import { deleteSession, updateSession, updateSetLog } from '../../db';
import { useSessionData, type SessionData } from '../../hooks/useSessionData';
import { useToday } from '../../hooks/useToday';
import { acquireWakeLock, releaseWakeLock } from '../../lib/device';
import { finishStatus, firstOpenSlot, isFinished } from '../../domain/sessionProgress';
import { sessionLoad, shouldStopRsaSet, shouldStopSprint } from '../../domain/stats';
import type { ReadinessColor } from '../../schema/program';
import type { SetLog } from '../../schema/userData';
import { Button, Card, COLOR_STYLE, ColorChip, Field, NumberInput, ScorePicker, Sheet } from '../../ui/primitives';
import { CheckinStage, WarmupStage } from './CheckinStages';
import { RestTimerBar } from './RestTimerBar';
import { SlotCard, type UnitLoggedInfo } from './SlotCard';

export function SessionPage() {
  const { id } = useParams();
  const data = useSessionData(id);
  const navigate = useNavigate();
  if (data === undefined) return <div className="p-6 text-slate-500">加载中…</div>;
  if (data === null) {
    return (
      <div className="space-y-3 p-6">
        <p className="text-slate-600">找不到这次训练记录。</p>
        <Button onClick={() => navigate('/')}>回今天</Button>
      </div>
    );
  }
  if (!program.days[data.session.dayId]) {
    return (
      <div className="space-y-3 p-6">
        <p className="text-slate-600">这条记录属于之前导入的另一份计划（{data.session.programId}）。在设置里切回那份计划后可以查看。</p>
        <Button onClick={() => navigate('/')}>回今天</Button>
      </div>
    );
  }
  return <SessionView data={data} />;
}

function SessionView({ data }: { data: SessionData }) {
  const { session } = data;
  const navigate = useNavigate();
  const today = useToday();
  const day = program.days[session.dayId]!;
  const [menuOpen, setMenuOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const back = () => navigate(session.date === today ? '/' : `/day/${session.date}`);
  const training = session.stage === 'training' || session.stage === 'finishing' || session.stage === 'done';

  return (
    <div className={`min-h-dvh ${session.restTimer && session.stage !== 'done' ? 'pb-32' : 'pb-10'}`}>
      <header className="pt-safe sticky top-0 z-20 border-b border-slate-200 bg-slate-50/95 backdrop-blur">
        <div className="flex items-center gap-2 px-2 py-2">
          <button type="button" onClick={back} className="press min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
            ‹
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-ink">
              {day.label} · {day.title}
            </div>
            <div className="text-xs text-slate-500">
              W{session.week} · {session.date}
              {session.stage === 'done' && ' · 已结束'}
            </div>
          </div>
          {training && session.readiness && (
            <button type="button" onClick={() => setColorOpen(true)} aria-label={`状态 ${session.readiness}，点击修改`} className="min-h-11 px-1">
              <ColorChip color={session.readiness} />
            </button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setMenuOpen(true)} aria-label="训练设置">
            开关
          </Button>
        </div>
      </header>

      <main className="space-y-3 px-4 pt-4">
        {session.stage === 'checkin' && <CheckinStage data={data} />}
        {session.stage === 'warmup' && <WarmupStage data={data} />}
        {training && <TrainingStage data={data} onFinished={back} />}
      </main>

      {session.stage === 'training' && <RestTimerBar session={session} />}
      <SessionMenu data={data} open={menuOpen} onClose={() => setMenuOpen(false)} onDeleted={back} />
      <ColorSheet data={data} open={colorOpen} onClose={() => setColorOpen(false)} />
    </div>
  );
}

function TrainingStage({ data, onFinished }: { data: SessionData; onFinished: () => void }) {
  const { session, slots, plan } = data;
  const [expanded, setExpanded] = useState<string | null>(() => session.cursor?.slotId ?? firstOpenSlot(slots));
  const [rpeFor, setRpeFor] = useState<SetLog | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [stopPrompt, setStopPrompt] = useState<{ slotId: string; message: string } | null>(null);
  const [dismissedStops, setDismissedStops] = useState<Record<string, number>>({});
  const active = session.stage === 'training';

  // 训练中保持屏幕常亮
  useEffect(() => {
    if (!active) return;
    void acquireWakeLock();
    const onVisible = () => document.visibilityState === 'visible' && void acquireWakeLock();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      void releaseWakeLock();
    };
  }, [active]);

  // 恢复时展开的动作已经做完，就跳到下一个没做完的
  useEffect(() => {
    if (expanded === null && session.cursor === null) setExpanded(firstOpenSlot(slots));
  }, [slots, expanded, session.cursor]);

  function expand(slotId: string | null) {
    setExpanded(slotId);
    if (active) void updateSession(session.id, { cursor: slotId ? { slotId, setIndex: 0, side: 'none' } : null });
  }

  async function onLogged(info: UnitLoggedInfo) {
    const now = Date.now();
    const patch: Parameters<typeof updateSession>[1] = {};
    if (active) patch.restTimer = info.unit.restAfterSec ? { slotId: info.slotId, startedAt: now, endsAt: now + info.unit.restAfterSec * 1000 } : null;
    if (info.slotDone) {
      const idx = slots.findIndex((s) => s.slot.slotId === info.slotId);
      const next = slots.slice(idx + 1).find((s) => !isFinished(s.progress)) ?? slots.find((s) => s.slot.slotId !== info.slotId && !isFinished(s.progress));
      const nextId = next?.slot.slotId ?? null;
      setExpanded(nextId);
      if (active) patch.cursor = nextId ? { slotId: nextId, setIndex: 0, side: 'none' } : null;
    }
    await updateSession(session.id, patch);
    if (info.askRpe) setRpeFor(info.log);

    // 冲刺停止提醒（只在填了计时时）
    const display = slots.find((s) => s.slot.slotId === info.slotId);
    if (display && display.slot.exercise.type === 'sprint' && info.log.sprintTimeSec !== null) {
      const logs = [...display.logs, info.log].filter((l) => l.sprintTimeSec !== null);
      const times = logs.map((l) => l.sprintTimeSec!);
      const rsa = display.slot.exercise.tags.includes(program.rules.rsaStop.tag);
      const groupTimes = rsa ? logs.filter((l) => Math.floor(l.setIndex / (display.slot.prescription.reps?.max ?? 1)) === info.unit.group).map((l) => l.sprintTimeSec!) : [];
      const message = rsa && shouldStopRsaSet(groupTimes, program.rules.rsaStop) ? program.rules.rsaStop.message : shouldStopSprint(times, program.rules.sprintStop) ? program.rules.sprintStop.message : null;
      if (message && (dismissedStops[info.slotId] ?? -1) < times.length && !info.slotDone) setStopPrompt({ slotId: info.slotId, message });
    }
  }

  if (plan.mode === 'redChoice') return <RedChoice data={data} onRested={onFinished} slotsDone={slots.length} />;

  const allDone = slots.length > 0 && slots.every((s) => isFinished(s.progress));

  return (
    <>
      {session.stage === 'done' && <DoneSummary data={data} onEdit={() => setFinishOpen(true)} />}
      {plan.banners.length > 0 && session.readiness !== 'RED' && (
        <div className="rounded-2xl bg-ball-soft p-3 text-sm text-ink" role="status">
          {plan.banners.join(' ')}
        </div>
      )}
      {session.readiness === 'RED' && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-900">{program.rules.adjustments.red.note}</p>}
      {slots.map((d) => (
        <SlotCard key={d.slot.slotId} data={data} display={d} expanded={expanded === d.slot.slotId} onToggle={() => expand(expanded === d.slot.slotId ? null : d.slot.slotId)} onLogged={onLogged} />
      ))}
      {active && (
        <div className="pt-2">
          <Button variant={allDone ? 'primary' : 'secondary'} size="lg" block onClick={() => setFinishOpen(true)}>
            结束训练
          </Button>
          {!allDone && <p className="mt-2 text-center text-xs text-slate-500">还有动作没做也可以结束，会记为「部分完成」。</p>}
        </div>
      )}
      <RpeSheet log={rpeFor} onClose={() => setRpeFor(null)} />
      <FinishSheet data={data} open={finishOpen} onClose={() => setFinishOpen(false)} onSaved={() => (active ? onFinished() : setFinishOpen(false))} />
      <Sheet open={!!stopPrompt} onClose={() => setStopPrompt(null)} title="冲刺变慢了">
        <p className="mb-4 text-slate-700">{stopPrompt?.message}</p>
        <div className="space-y-2">
          <Button
            variant="primary"
            size="lg"
            block
            onClick={async () => {
              const states = { ...session.slotStates, [stopPrompt!.slotId]: { state: 'ended_early' as const, reason: 'sprint_slowdown', at: Date.now() } };
              await updateSession(session.id, { slotStates: states });
              setStopPrompt(null);
            }}
          >
            结束该项目
          </Button>
          <Button
            block
            onClick={() => {
              const d = slots.find((s) => s.slot.slotId === stopPrompt!.slotId);
              setDismissedStops((m) => ({ ...m, [stopPrompt!.slotId]: (d?.logs.length ?? 0) + 1 }));
              setStopPrompt(null);
            }}
          >
            继续
          </Button>
        </div>
      </Sheet>
    </>
  );
}

function RedChoice({ data, onRested, slotsDone }: { data: SessionData; onRested: () => void; slotsDone: number }) {
  const { session } = data;
  const options = program.rules.adjustments.red.options;
  async function pick(id: string) {
    const option = options.find((o) => o.id === id)!;
    if (option.slots.length === 0) {
      const now = Date.now();
      await updateSession(session.id, {
        redOptionId: id,
        status: slotsDone > 0 ? 'partial' : option.sessionStatus,
        stage: 'done',
        endedAt: now,
        restTimer: null,
        durationMin: slotsDone > 0 && session.startedAt ? Math.max(1, Math.round((now - session.startedAt) / 60_000)) : null,
      });
      onRested();
    } else {
      await updateSession(session.id, { redOptionId: id, cursor: null });
    }
  }
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold text-ink">今天状态 RED</h2>
      <p className="text-sm text-slate-600">{program.rules.readiness.descriptions.RED}</p>
      {options.map((o) => (
        <Button key={o.id} variant={o.slots.length ? 'primary' : 'secondary'} size="lg" block onClick={() => pick(o.id)}>
          {o.label}
        </Button>
      ))}
      <p className="text-xs text-slate-500">选休息会记为休息日，不算没完成。</p>
    </Card>
  );
}

function RpeSheet({ log, onClose }: { log: SetLog | null; onClose: () => void }) {
  return (
    <Sheet open={!!log} onClose={onClose} title="末组 RPE">
      <p className="mb-3 text-sm text-slate-600">RPE 7 ≈ 还能做 3 次，RPE 8 ≈ 还能做 2 次。</p>
      <div role="radiogroup" aria-label="末组 RPE" className="grid grid-cols-5 gap-2">
        {[6, 7, 8, 9, 10].map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={false}
            aria-label={`RPE ${v}`}
            onClick={async () => {
              await updateSetLog(log!.id, { rpe: v });
              onClose();
            }}
            className="min-h-14 rounded-xl bg-white text-xl font-bold tabular-nums ring-1 ring-slate-200 active:bg-ink active:text-white"
          >
            {v}
          </button>
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-1 text-xs text-slate-500">
        <div>6：还能做 4 次以上 · 7：还能做 3 次 · 8：还能做 2 次</div>
        <div>9：还能做 1 次 · 10：做不了更多</div>
      </dl>
      <Button variant="ghost" block className="mt-3" onClick={onClose}>
        先不填
      </Button>
    </Sheet>
  );
}

function FinishSheet({ data, open, onClose, onSaved }: { data: SessionData; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { session, slots, plan } = data;
  const defaultMinutes = useMemo(() => {
    if (session.durationMin !== null) return session.durationMin;
    if (!session.startedAt) return 0;
    return Math.max(1, Math.round((Date.now() - session.startedAt) / 60_000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session.durationMin, session.startedAt]);
  const [minutes, setMinutes] = useState('');
  const [rpe, setRpe] = useState<number | null>(session.sessionRpe);
  const [soreness, setSoreness] = useState<number | null>(session.legSoreness);
  useEffect(() => {
    if (open) {
      setMinutes(String(defaultMinutes));
      setRpe(session.sessionRpe);
      setSoreness(session.legSoreness);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const valid = Number(minutes) >= 0 && minutes !== '' && rpe !== null && soreness !== null;
  async function save() {
    if (!valid) return;
    const status = plan.mode === 'redRest' ? 'rested' : finishStatus(slots);
    await updateSession(session.id, {
      durationMin: Number(minutes),
      sessionRpe: rpe,
      legSoreness: soreness,
      status,
      stage: 'done',
      endedAt: session.endedAt ?? Date.now(),
      restTimer: null,
      cursor: null,
    });
    onSaved();
  }
  const load = valid ? Math.round(Number(minutes) * rpe!) : null;
  return (
    <Sheet open={open} onClose={onClose} title={session.stage === 'done' ? '修改结束信息' : '结束训练'}>
      <div className="space-y-5">
        <Field label="时长" hint="默认是开始到现在的实际时间，可以改">
          <NumberInput label="训练时长（分钟）" value={minutes} onChange={setMinutes} unit="分钟" step="1" />
        </Field>
        <Field label="整节课 session RPE（0–10）">
          <ScorePicker label="session RPE" value={rpe} onChange={setRpe} />
        </Field>
        <Field label="腿部酸痛（0–10）">
          <ScorePicker label="结束时腿部酸痛" value={soreness} onChange={setSoreness} />
        </Field>
        {load !== null && <p className="text-sm text-slate-600">负荷 = {minutes} 分钟 × {rpe} = <span className="font-semibold text-ink">{load}</span></p>}
        <Button variant="primary" size="lg" block disabled={!valid} onClick={save}>
          保存
        </Button>
      </div>
    </Sheet>
  );
}

function DoneSummary({ data, onEdit }: { data: SessionData; onEdit: () => void }) {
  const { session } = data;
  const label = { completed: '完成', partial: '部分完成', rested: '休息', replaced_by_basketball: '被篮球替换', in_progress: '进行中', planned: '' }[session.status];
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink">{label}</h2>
        <Button size="sm" onClick={onEdit}>
          修改
        </Button>
      </div>
      <p className="text-sm text-slate-600">
        {session.durationMin ?? '—'} 分钟 · sRPE {session.sessionRpe ?? '—'} · 负荷 {sessionLoad(session) ?? '—'} · 腿部酸痛 {session.legSoreness ?? '—'}
      </p>
      <p className="text-xs text-slate-500">下面的每一组都可以点「修改」；改完后进阶建议会自动重新计算。</p>
    </Card>
  );
}

function ColorSheet({ data, open, onClose }: { data: SessionData; open: boolean; onClose: () => void }) {
  const { session } = data;
  async function pick(c: ReadinessColor) {
    if (c !== session.readiness && session.readiness) {
      await updateSession(session.id, {
        readiness: c,
        colorChanges: [...session.colorChanges, { at: Date.now(), from: session.readiness, to: c }],
        ...(c !== 'RED' ? { redOptionId: null } : {}),
      });
    }
    onClose();
  }
  return (
    <Sheet open={open} onClose={onClose} title="修改今天的状态">
      <p className="mb-3 text-sm text-slate-600">只改写还没做的动作，已经完成的记录不动。</p>
      <div className="space-y-2">
        {(['GREEN', 'YELLOW', 'RED'] as const).map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => pick(c)}
            aria-pressed={session.readiness === c}
            className={`flex min-h-14 w-full flex-col items-start justify-center rounded-xl px-4 text-left ring-1 ${session.readiness === c ? `${COLOR_STYLE[c].solid} ring-transparent` : 'bg-white ring-slate-200'}`}
          >
            <span className="font-semibold">{c}</span>
            <span className={`text-xs ${session.readiness === c ? 'text-white/90' : 'text-slate-500'}`}>{program.rules.readiness.descriptions[c]}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function SessionMenu({ data, open, onClose, onDeleted }: { data: SessionData; open: boolean; onClose: () => void; onDeleted: () => void }) {
  const { session } = data;
  return (
    <Sheet open={open} onClose={onClose} title="开关">
      <div className="space-y-2">
        {program.rules.toggles.map((t) => {
          const on = !!session.toggles[t.id];
          return (
            <button
              key={t.id}
              type="button"
              role="switch"
              aria-checked={on}
              onClick={() => updateSession(session.id, { toggles: { ...session.toggles, [t.id]: !on } })}
              className="flex min-h-14 w-full items-center justify-between rounded-xl bg-white px-4 text-left ring-1 ring-slate-200"
            >
              <span>
                <span className="font-medium">{t.label}</span>
                {t.note && <span className="block text-xs text-slate-500">{t.note}</span>}
              </span>
              <span className={`relative h-7 w-12 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-slate-300'}`} aria-hidden>
                <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
              </span>
            </button>
          );
        })}
        <p className="pt-1 text-xs text-slate-500">训练前和训练中都可以切换；已完成的记录不受影响。</p>
        <div className="pt-4">
          <Button
            variant="danger"
            block
            onClick={async () => {
              if (!confirm(session.stage === 'done' ? '删除这次训练的全部记录？' : '放弃这次训练并删除已记的组？')) return;
              await deleteSession(session.id);
              onClose();
              onDeleted();
            }}
          >
            {session.stage === 'done' ? '删除这次记录' : '放弃这次训练'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
