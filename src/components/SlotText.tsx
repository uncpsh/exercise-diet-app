/** 处方文字：调整后的写在原处方旁，原处方用删除线（SPEC 4.3） */
import { program } from '../data/program';
import { removedLabel, type PlannedSlot } from '../domain/adjust';
import { formatIntensity, formatRest, formatVolume } from '../domain/format';

export function Diff({ from, to }: { from: string; to: string }) {
  if (!from || from === to) return <>{to}</>;
  return (
    <>
      <del className="mr-1 text-slate-500 decoration-slate-400" aria-label={`原处方 ${from}`}>
        {from}
      </del>
      <span className="font-semibold text-ink">{to}</span>
    </>
  );
}

export function slotTexts(slot: PlannedSlot) {
  const originalExercise = program.exercises[slot.original.exerciseId] ?? slot.exercise;
  return {
    volume: formatVolume(slot.prescription, slot.exercise),
    originalVolume: formatVolume(slot.original.prescription, originalExercise),
    intensity: formatIntensity(slot.prescription.intensity),
    originalIntensity: formatIntensity(slot.original.prescription.intensity),
    rest: formatRest(slot.prescription.restSec),
  };
}

export function SlotName({ slot }: { slot: PlannedSlot }) {
  if (slot.original.name !== slot.name) {
    return (
      <>
        <del className="mr-1 font-normal text-slate-500">{slot.original.name}</del>
        {slot.name}
      </>
    );
  }
  return <>{slot.name}</>;
}

/** 今天页 / 日历详情里的一行处方 */
export function SlotSummaryRow({ slot, extra }: { slot: PlannedSlot; extra?: React.ReactNode }) {
  const t = slotTexts(slot);
  const removed = !!slot.removed;
  // 分段处方（控球 8 分钟 → 投篮 10 分钟）太长，单独占一行
  const long = t.volume.length > 12;
  const volume = (
    <div className={`tabular-nums ${long ? 'mt-0.5 text-sm text-slate-700' : 'shrink-0 text-right'} ${removed ? 'line-through' : ''}`}>
      <Diff from={t.originalVolume} to={t.volume} />
    </div>
  );
  return (
    <li className={`py-2.5 ${removed ? 'opacity-60' : ''}`} data-slot={slot.slotId}>
      <div className="flex items-start justify-between gap-3">
        <div className={`min-w-0 font-medium ${removed ? 'line-through' : ''}`}>
          <SlotName slot={slot} />
          {slot.priority === 'accessory' && <span className="ml-1.5 align-middle text-[11px] font-normal text-slate-500">辅助</span>}
        </div>
        {!long && volume}
      </div>
      {long && volume}
      {(t.intensity || t.rest || removed) && (
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
          {removed && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600 no-underline">{removedLabel(program, slot.removed!)}</span>}
          {t.intensity && (
            <span>
              <Diff from={t.originalIntensity} to={t.intensity} />
            </span>
          )}
          {t.rest && <span>休 {t.rest}</span>}
        </div>
      )}
      {slot.substitution?.note && !removed && <div className="mt-1 text-xs text-accent">{slot.substitution.note}</div>}
      {extra}
    </li>
  );
}
