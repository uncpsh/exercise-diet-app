/** 训练中的一个动作：当前动作展开，其余折叠；按类型提供最快的记录方式（SPEC 4.4） */
import { useEffect, useMemo, useState } from 'react';
import { program } from '../../data/program';
import { addSetLog, deleteSetLog, updateSession, updateSetLog } from '../../db';
import { SwipeRow } from '../../components/Gestures';
import { removedLabel } from '../../domain/adjust';
import { formatRange } from '../../domain/format';
import { resolveDay } from '../../domain/program';
import { incrementFor, suggestLoad, type Suggestion } from '../../domain/progression';
import { slotUnits, unitKey, type DisplaySlot, type Unit } from '../../domain/sessionProgress';
import { unlockAudio } from '../../lib/device';
import { useNow } from '../../hooks/useToday';
import type { SessionData } from '../../hooks/useSessionData';
import type { SetLog } from '../../schema/userData';
import { Diff, SlotName, slotTexts } from '../../components/SlotText';
import { Button, Field, NumberInput, ScorePicker, Segmented, Sheet, Stepper } from '../../ui/primitives';

export interface UnitLoggedInfo {
  slotId: string;
  log: SetLog;
  unit: Unit;
  slotDone: boolean;
  askRpe: boolean;
}

const STATUS_ICON: Record<DisplaySlot['progress'], { icon: string; cls: string; label: string }> = {
  todo: { icon: '○', cls: 'text-slate-500', label: '待做' },
  partial: { icon: '◐', cls: 'text-accent [text-shadow:0_0_10px_var(--color-accent)]', label: '进行中' },
  done: { icon: '✓', cls: 'text-green [text-shadow:0_0_10px_var(--color-green)]', label: '完成' },
  skipped: { icon: '–', cls: 'text-slate-500', label: '跳过' },
  ended_early: { icon: '■', cls: 'text-slate-500', label: '已结束' },
  removed: { icon: '×', cls: 'text-slate-500', label: '已删' },
};

function prevWeekSets(week: number, dayId: string, slotId: string): number | null {
  if (week <= 1) return null;
  const prev = program.weeks.find((w) => w.week === week - 1);
  if (!prev || !Object.values(program.schedules[prev.schedule]!).includes(dayId)) return null;
  return resolveDay(program, week - 1, dayId).find((s) => s.slotId === slotId)?.prescription.sets ?? null;
}

export function SlotCard({
  data,
  display,
  expanded,
  onToggle,
  onLogged,
}: {
  data: SessionData;
  display: DisplaySlot;
  expanded: boolean;
  onToggle: () => void;
  onLogged: (info: UnitLoggedInfo) => void;
}) {
  const { session } = data;
  const { slot, logs, progress } = display;
  const t = slotTexts(slot);
  const units = useMemo(() => slotUnits(slot), [slot]);
  const done = useMemo(() => new Map(logs.filter((l) => l.completed).map((l) => [unitKey(l.setIndex, l.side), l])), [logs]);
  const nextUnit = units.find((u) => !done.has(unitKey(u.setIndex, u.side)));
  const finishedState = progress === 'skipped' || progress === 'ended_early' || progress === 'removed';
  const [editing, setEditing] = useState<SetLog | null>(null);
  const status = STATUS_ICON[progress];
  const type = slot.exercise.type;

  const suggestion: Suggestion | null = useMemo(() => {
    if (type !== 'strength') return null;
    const baseSlot = program.days[session.dayId]?.slots.find((s) => s.id === slot.slotId);
    return suggestLoad({
      program,
      exercise: slot.exercise,
      week: session.week,
      currentSets: slot.original.prescription.sets,
      prevWeekSets: baseSlot ? prevWeekSets(session.week, session.dayId, slot.slotId) : null,
      incrementKg: incrementFor(program, slot.exerciseId, data.settings?.incrementKg ?? {}),
      history: data.history.get(slot.exerciseId) ?? [],
    });
  }, [type, slot, session.week, session.dayId, data.settings, data.history]);

  const dropSet = !!session.slotChoices[slot.slotId]?.dropSet;
  const lastLoggedWeight = [...logs].reverse().find((l) => l.weightKg !== null)?.weightKg ?? null;
  const suggestedWeight =
    suggestion && 'weightKg' in suggestion ? (suggestion.kind === 'decrease' && dropSet ? (suggestion.last.weightKg ?? suggestion.weightKg) : suggestion.weightKg) : null;
  const defaultWeight = lastLoggedWeight ?? suggestedWeight;

  async function log(unit: Unit, values: Partial<Pick<SetLog, 'weightKg' | 'reps' | 'durationSec' | 'sprintTimeSec'>>) {
    unlockAudio();
    const saved = await addSetLog({
      sessionId: session.id,
      date: session.date,
      slotId: slot.slotId,
      exerciseId: slot.exerciseId,
      setIndex: unit.setIndex,
      side: unit.side,
      weightKg: values.weightKg ?? null,
      reps: values.reps ?? null,
      durationSec: values.durationSec ?? null,
      sprintTimeSec: values.sprintTimeSec ?? null,
      rpe: null,
      completed: true,
      readiness: data.color,
      targetSets: slot.prescription.sets,
      targetReps: slot.prescription.reps ?? null,
    });
    const doneCount = new Set([...done.keys(), unitKey(unit.setIndex, unit.side)]).size;
    const slotDone = doneCount >= units.length;
    onLogged({ slotId: slot.slotId, log: saved, unit, slotDone, askRpe: slotDone && type === 'strength' && !!slot.prescription.intensity?.rpe });
  }

  async function setSlotState(state: 'skipped' | 'ended_early' | 'removed' | null, reason: string | null = null) {
    const states = { ...session.slotStates };
    if (state) states[slot.slotId] = { state, reason, at: Date.now() };
    else delete states[slot.slotId];
    await updateSession(session.id, { slotStates: states, ...(state && session.restTimer?.slotId === slot.slotId ? { restTimer: null } : {}) });
  }

  async function choose(patch: { exerciseId?: string; dropSet?: boolean }) {
    await updateSession(session.id, { slotChoices: { ...session.slotChoices, [slot.slotId]: { ...session.slotChoices[slot.slotId], ...patch } } });
  }

  const removed = !!slot.removed && progress === 'removed';

  return (
    <section className={`tile rounded-[22px] transition-shadow duration-300 ${expanded ? 'shadow-[inset_0_0_0_1px_rgb(255_255_255/0.16),0_16px_40px_-20px_rgb(0_0_0/0.9)]' : ''} ${removed ? 'opacity-60' : ''}`} data-testid={`slot-${slot.slotId}`} data-progress={progress} data-logged={done.size}>
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="press flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
        {/* 状态变化时换 key，让新图标轻轻弹一下 */}
        <span key={progress} className={`pop w-5 text-center text-lg ${status.cls}`} aria-label={status.label}>
          {status.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block font-semibold text-ink ${removed ? 'line-through' : ''}`}>
            <SlotName slot={slot} />
          </span>
          <span className="block text-sm text-slate-600 tabular-nums">
            <Diff from={t.originalVolume} to={t.volume} />
            {slot.removed && <span className="ml-2 text-xs text-slate-500">{removedLabel(program, slot.removed)}</span>}
            {!slot.removed && finishedState && <span className="ml-2 text-xs text-slate-500">{status.label}</span>}
          </span>
        </span>
        <span className={`text-slate-500 transition-transform ${expanded ? 'rotate-90' : ''}`} aria-hidden>
          ›
        </span>
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-slate-100 px-4 pt-3 pb-4">
          <div className="space-y-1 text-sm text-slate-600">
            {t.intensity && (
              <p>
                强度：<Diff from={t.originalIntensity} to={t.intensity} />
              </p>
            )}
            {t.rest && <p>组间休息：{t.rest}</p>}
            {slot.prescription.repRestSec && <p>每次之间休 {formatRange(slot.prescription.repRestSec)} 秒</p>}
            {slot.prescription.restNote && <p>{slot.prescription.restNote}</p>}
            {slot.prescription.note && <p>{slot.prescription.note}</p>}
            {slot.substitution?.note && <p className="text-accent">{slot.substitution.note}</p>}
            {slot.exercise.cues.map((c) => (
              <p key={c} className="text-slate-500">
                · {c}
              </p>
            ))}
          </div>

          {slot.options.length > 1 && logs.length === 0 && (
            <Segmented
              label="选择动作"
              value={slot.exerciseId}
              onChange={(v) => choose({ exerciseId: v })}
              options={slot.options.map((id) => ({ value: id, label: program.exercises[id]!.name }))}
            />
          )}

          {suggestion && <SuggestionBox suggestion={suggestion} dropSet={dropSet} onDropSet={(v) => choose({ dropSet: v })} canChange={logs.length === 0} />}

          {type === 'plyo' && data.plyoWarning && progress === 'todo' && (
            <div className="rounded-xl bg-ball-soft p-3 text-sm text-ink">
              {program.rules.basketball.plyoWarning.message}
              <Button size="sm" className="mt-2" onClick={() => setSlotState('removed', 'basketball')}>
                删除这项跳跃
              </Button>
            </div>
          )}

          <ul className="space-y-2">
            {units.map((u) => {
              const l = done.get(unitKey(u.setIndex, u.side));
              if (l) return <LoggedRow key={unitKey(u.setIndex, u.side)} unit={u} log={l} display={display} onEdit={() => setEditing(l)} />;
              if (u === nextUnit && !finishedState && !slot.removed) {
                return (
                  <li key={`${unitKey(u.setIndex, u.side)}|${defaultWeight}`}>
                    <ActiveUnit display={display} unit={u} defaultWeight={defaultWeight} sessionId={session.id} onLog={(v) => log(u, v)} />
                  </li>
                );
              }
              return (
                <li key={unitKey(u.setIndex, u.side)} className="flex min-h-10 items-center justify-between rounded-xl px-3 text-sm text-slate-500 ring-1 ring-slate-100">
                  <span>{u.label}</span>
                  <span className="tabular-nums">{targetText(display, defaultWeight)}</span>
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap gap-2 pt-1">
            {finishedState ? (
              <Button size="sm" variant="ghost" onClick={() => setSlotState(null)}>
                {progress === 'removed' ? '恢复这项' : progress === 'skipped' ? '撤销跳过' : '继续这项'}
              </Button>
            ) : (
              progress !== 'done' &&
              !slot.removed && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => setSlotState('skipped')}>
                    跳过此项
                  </Button>
                  {program.rules.lossOfControl.types.includes(type) && (
                    <Button size="sm" variant="ghost" onClick={() => confirm(`${program.rules.lossOfControl.label}？`) && setSlotState('ended_early', 'loss_of_control')}>
                      {program.rules.lossOfControl.label}
                    </Button>
                  )}
                </>
              )
            )}
          </div>
        </div>
      )}
      {editing && <EditLogSheet log={editing} display={display} onClose={() => setEditing(null)} />}
    </section>
  );
}

function targetText(display: DisplaySlot, weight: number | null): string {
  const { slot } = display;
  const rx = slot.prescription;
  if (slot.exercise.type === 'strength') {
    const w = slot.exercise.isBodyweight ? '自重' : weight !== null ? `${weight} kg` : '';
    const amount = rx.holdSec ? `${formatRange(rx.holdSec)} 秒` : rx.reps ? `${formatRange(rx.reps)} 次` : rx.distanceM ? `${rx.distanceM} m` : '';
    return [w, amount].filter(Boolean).join(' × ');
  }
  if (rx.durationMin) return `${formatRange(rx.durationMin)} 分钟`;
  if (rx.reps && rx.distanceM) return `${rx.distanceM} m`;
  if (rx.reps) return `${formatRange(rx.reps)} ${rx.repUnit ?? '次'}`;
  if (rx.segmentsM) return `${rx.segmentsM.join('+')} m`;
  if (rx.distanceM) return `${rx.distanceM} m`;
  return '';
}

function logText(log: SetLog, display: DisplaySlot): string {
  const parts: string[] = [];
  const { exercise } = display.slot;
  if (exercise.type === 'strength') {
    if (log.weightKg !== null && !exercise.isBodyweight) parts.push(`${log.weightKg} kg`);
    if (log.durationSec !== null) parts.push(`${log.durationSec} 秒`);
    else if (log.reps !== null) parts.push(`${log.reps} 次`);
    if (log.rpe !== null) parts.push(`RPE ${log.rpe}`);
  } else if (log.durationSec !== null && ['conditioning', 'skill', 'mobility'].includes(exercise.type)) {
    parts.push(`${Math.round(log.durationSec / 60)} 分钟`);
  } else {
    parts.push('完成');
    if (log.sprintTimeSec !== null) parts.push(`${log.sprintTimeSec} 秒`);
  }
  return parts.join(' × ').replace(' × RPE', ' · RPE');
}

/** 记过的一组：左滑露出「删除」（和「修改 → 删除这一组」是同一个操作） */
function LoggedRow({ unit, log, display, onEdit }: { unit: Unit; log: SetLog; display: DisplaySlot; onEdit: () => void }) {
  return (
    <li className="rounded-xl" data-testid="logged-unit">
      <SwipeRow className="rounded-xl" onDelete={() => void deleteSetLog(log.id)}>
        <div className="flex min-h-11 items-center justify-between rounded-xl bg-emerald-50 px-3 text-sm">
          <span className="text-emerald-800">✓ {unit.label === '完成' ? '' : unit.label}</span>
          <span className="flex items-center gap-2">
            <span className="font-semibold tabular-nums text-ink">{logText(log, display)}</span>
            <button type="button" onClick={onEdit} className="press min-h-11 px-2 text-xs text-slate-500" aria-label={`修改 ${display.slot.name} ${unit.label}`}>
              修改
            </button>
          </span>
        </div>
      </SwipeRow>
    </li>
  );
}

function SuggestionBox({ suggestion, dropSet, onDropSet, canChange }: { suggestion: Suggestion; dropSet: boolean; onDropSet: (v: boolean) => void; canChange: boolean }) {
  if (suggestion.kind === 'none' || suggestion.kind === 'bodyweight') {
    return (
      <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600" data-testid="suggestion">
        {suggestion.reason}
      </p>
    );
  }
  const headline = suggestion.kind === 'increase' ? '建议加重' : suggestion.kind === 'decrease' ? '建议减重' : '建议重量';
  return (
    <div className="space-y-2 rounded-xl bg-accent-soft/60 p-3" data-testid="suggestion">
      <p className="text-sm text-slate-600">
        {headline}{' '}
        <span className="text-xl font-bold tabular-nums text-ink" data-testid="suggested-weight">
          {dropSet && suggestion.kind === 'decrease' ? suggestion.last.weightKg : suggestion.weightKg} kg
        </span>
      </p>
      <p className="text-sm text-slate-700" data-testid="suggestion-reason">
        {suggestion.reason}
      </p>
      {suggestion.kind === 'decrease' && suggestion.dropSetOption && canChange && (
        <Segmented
          label="减重或少一组"
          value={dropSet ? 'drop' : 'load'}
          onChange={(v) => onDropSet(v === 'drop')}
          options={[
            { value: 'load', label: `减重到 ${suggestion.weightKg} kg` },
            { value: 'drop', label: '保持重量，少一组' },
          ]}
        />
      )}
    </div>
  );
}

const ACTIVITY_TIMER_KEY = (sessionId: string, slotId: string) => `activity-timer:${sessionId}:${slotId}`;

function ActiveUnit({
  display,
  unit,
  defaultWeight,
  sessionId,
  onLog,
}: {
  display: DisplaySlot;
  unit: Unit;
  defaultWeight: number | null;
  sessionId: string;
  onLog: (v: Partial<Pick<SetLog, 'weightKg' | 'reps' | 'durationSec' | 'sprintTimeSec'>>) => Promise<void>;
}) {
  const { slot } = display;
  const rx = slot.prescription;
  const type = slot.exercise.type;
  const label = `完成 ${slot.name} ${unit.label}`;
  const [busy, setBusy] = useState(false);
  const submit = async (v: Parameters<typeof onLog>[0]) => {
    if (busy) return;
    setBusy(true);
    try {
      await onLog(v);
    } finally {
      setBusy(false);
    }
  };

  if (type === 'strength') return <StrengthUnit display={display} unit={unit} defaultWeight={defaultWeight} label={label} busy={busy} onSubmit={submit} />;

  const timed = ['conditioning', 'skill', 'mobility'].includes(type);
  if (timed && rx.sets === 1) return <TimedUnit display={display} sessionId={sessionId} label={label} busy={busy} onSubmit={submit} />;

  return <QuickUnit display={display} unit={unit} label={label} busy={busy} onSubmit={submit} />;
}

function StrengthUnit({
  display,
  unit,
  defaultWeight,
  label,
  busy,
  onSubmit,
}: {
  display: DisplaySlot;
  unit: Unit;
  defaultWeight: number | null;
  label: string;
  busy: boolean;
  onSubmit: (v: Partial<SetLog>) => void;
}) {
  const { slot } = display;
  const rx = slot.prescription;
  const bodyweight = slot.exercise.isBodyweight;
  const [weight, setWeight] = useState(defaultWeight !== null ? String(defaultWeight) : '');
  const [reps, setReps] = useState(rx.reps?.max ?? 0);
  const [hold, setHold] = useState(rx.holdSec?.max ?? 0);
  const weightOk = bodyweight || Number(weight) > 0;
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-ink/10" data-testid="active-unit">
      <div className="text-sm font-medium text-slate-700">{unit.label}</div>
      <div className="flex items-center gap-2">
        {bodyweight ? (
          <span className="min-h-11 flex-1 content-center rounded-xl bg-white px-3 text-sm text-slate-500 ring-1 ring-slate-200">自重</span>
        ) : (
          <NumberInput label={`${slot.name} 重量`} value={weight} onChange={setWeight} unit="kg" className="flex-1" />
        )}
        {rx.holdSec ? (
          <Stepper label="保持秒数" value={hold} onChange={setHold} step={5} unit="秒" />
        ) : rx.reps ? (
          <Stepper label="次数" value={reps} onChange={setReps} unit="次" />
        ) : null}
      </div>
      {slot.exercise.weightNote && !bodyweight && <p className="text-xs text-slate-500">{slot.exercise.weightNote}</p>}
      <Button
        variant="primary"
        size="lg"
        block
        disabled={busy || !weightOk}
        aria-label={label}
        onClick={() => onSubmit({ weightKg: bodyweight ? null : Number(weight), reps: rx.reps ? reps : null, durationSec: rx.holdSec ? hold : null })}
      >
        完成
      </Button>
    </div>
  );
}

function QuickUnit({ display, unit, label, busy, onSubmit }: { display: DisplaySlot; unit: Unit; label: string; busy: boolean; onSubmit: (v: Partial<SetLog>) => void }) {
  const { slot } = display;
  const rx = slot.prescription;
  const sprint = slot.exercise.type === 'sprint';
  const [time, setTime] = useState('');
  const duration = rx.durationMin ? rx.durationMin.max * 60 : null;
  return (
    <div className="space-y-2" data-testid="active-unit">
      {sprint && <NumberInput label="冲刺计时（秒，可不填）" value={time} onChange={setTime} unit="秒（选填）" />}
      <Button
        variant="primary"
        size="lg"
        block
        disabled={busy}
        aria-label={label}
        onClick={() => onSubmit({ reps: rx.reps?.max ?? null, durationSec: duration, sprintTimeSec: sprint && Number(time) > 0 ? Number(time) : null })}
      >
        完成 · {unit.label}
      </Button>
    </div>
  );
}

function TimedUnit({ display, sessionId, label, busy, onSubmit }: { display: DisplaySlot; sessionId: string; label: string; busy: boolean; onSubmit: (v: Partial<SetLog>) => void }) {
  const { slot } = display;
  const key = ACTIVITY_TIMER_KEY(sessionId, slot.slotId);
  const [startedAt, setStartedAt] = useState<number | null>(() => {
    try {
      const v = localStorage.getItem(key);
      return v ? Number(v) : null;
    } catch {
      return null;
    }
  });
  const now = useNow(1000, startedAt !== null);
  const elapsedMin = startedAt ? (now - startedAt) / 60_000 : 0;
  const planned = slot.prescription.durationMin?.max ?? 0;
  const [minutes, setMinutes] = useState(String(planned));
  useEffect(() => {
    if (startedAt) setMinutes(String(Math.max(1, Math.round(elapsedMin))));
  }, [startedAt, Math.round(elapsedMin)]); // eslint-disable-line react-hooks/exhaustive-deps

  function start() {
    const t = Date.now();
    setStartedAt(t);
    try {
      localStorage.setItem(key, String(t));
    } catch {
      // ignore
    }
  }
  function finish() {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
    onSubmit({ durationSec: Math.round(Number(minutes) * 60) });
  }
  const mm = Math.floor(elapsedMin);
  const ss = Math.floor((elapsedMin - mm) * 60);
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3 ring-1 ring-ink/10" data-testid="active-unit">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-slate-600">计划 {slot.prescription.durationMin ? formatRange(slot.prescription.durationMin) : ''} 分钟</span>
        {startedAt ? (
          <span className="text-2xl font-bold tabular-nums text-ink">
            {mm}:{String(ss).padStart(2, '0')}
          </span>
        ) : (
          <Button size="sm" onClick={start}>
            开始计时
          </Button>
        )}
      </div>
      <NumberInput label="实际分钟" value={minutes} onChange={setMinutes} unit="分钟" step="1" />
      <Button variant="primary" size="lg" block disabled={busy || !(Number(minutes) > 0)} aria-label={label} onClick={finish}>
        完成
      </Button>
    </div>
  );
}

function EditLogSheet({ log, display, onClose }: { log: SetLog; display: DisplaySlot; onClose: () => void }) {
  const { exercise } = display.slot;
  const strength = exercise.type === 'strength';
  const timed = ['conditioning', 'skill', 'mobility'].includes(exercise.type);
  const [weight, setWeight] = useState(log.weightKg !== null ? String(log.weightKg) : '');
  const [reps, setReps] = useState(log.reps ?? 0);
  const [rpe, setRpe] = useState<number | null>(log.rpe);
  const [time, setTime] = useState(log.sprintTimeSec !== null ? String(log.sprintTimeSec) : '');
  const [minutes, setMinutes] = useState(log.durationSec !== null ? String(timed ? Math.round(log.durationSec / 60) : log.durationSec) : '');

  async function save() {
    await updateSetLog(log.id, {
      weightKg: weight === '' ? null : Number(weight),
      reps: log.reps !== null || strength ? reps : null,
      rpe,
      sprintTimeSec: time === '' ? null : Number(time),
      durationSec: minutes === '' ? null : timed ? Math.round(Number(minutes) * 60) : Number(minutes),
    });
    onClose();
  }

  return (
    <Sheet open onClose={onClose} title={`修改 · ${display.slot.name}`}>
      <div className="space-y-4">
        {strength && !exercise.isBodyweight && (
          <Field label="重量">
            <NumberInput label="重量" value={weight} onChange={setWeight} unit="kg" />
          </Field>
        )}
        {strength && log.durationSec !== null && (
          <Field label="保持秒数">
            <NumberInput label="保持秒数" value={minutes} onChange={setMinutes} unit="秒" step="1" />
          </Field>
        )}
        {(strength ? log.durationSec === null : log.reps !== null && exercise.type === 'plyo') && (
          <Field label="次数">
            <Stepper label="次数" value={reps} onChange={setReps} unit="次" />
          </Field>
        )}
        {strength && (
          <Field label="RPE（只有末组需要）" hint="RPE 7 ≈ 还能做 3 次，RPE 8 ≈ 还能做 2 次">
            <ScorePicker label="RPE" value={rpe} onChange={setRpe} min={5} max={10} />
          </Field>
        )}
        {exercise.type === 'sprint' && (
          <Field label="冲刺计时">
            <NumberInput label="冲刺计时" value={time} onChange={setTime} unit="秒" />
          </Field>
        )}
        {timed && (
          <Field label="实际分钟">
            <NumberInput label="实际分钟" value={minutes} onChange={setMinutes} unit="分钟" step="1" />
          </Field>
        )}
        <Button variant="primary" size="lg" block onClick={save}>
          保存
        </Button>
        <Button
          variant="danger"
          block
          onClick={async () => {
            await deleteSetLog(log.id);
            onClose();
          }}
        >
          删除这一组
        </Button>
      </div>
    </Sheet>
  );
}
