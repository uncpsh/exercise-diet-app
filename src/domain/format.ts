/** 处方 → 中文显示文字（界面和审阅文档共用） */
import type { Exercise, Intensity, Prescription, Range } from '../schema/program';

export function formatRange(r: Range): string {
  return r.min === r.max ? `${r.min}` : `${r.min}–${r.max}`;
}

/** 组 × 次 / 距离 / 时长，如 4×3、4×10 m、4×(5+3 m)、2 组×4 次×15 m、25 分钟 */
export function formatVolume(rx: Prescription, exercise: Pick<Exercise, 'perSide'>): string {
  const side = exercise.perSide ? '/侧' : '';
  const sets = rx.sets;
  if (rx.parts) return rx.parts.map((p) => `${p.label} ${formatRange(p.durationMin)} 分钟`).join(' → ');
  if (rx.durationMin) return `${sets > 1 ? `${sets}×` : ''}${formatRange(rx.durationMin)} 分钟${side}`;
  if (rx.holdSec) return `${sets}×${formatRange(rx.holdSec)} 秒${side}`;
  if (rx.reps && rx.distanceM) return `${sets} 组×${formatRange(rx.reps)} 次×${rx.distanceM} m${side}`;
  if (rx.reps) return `${sets}×${formatRange(rx.reps)}${rx.repUnit ? ` ${rx.repUnit}` : ''}${side}`;
  if (rx.segmentsM) return `${sets}×(${rx.segmentsM.join('+')} m)${side}`;
  if (rx.distanceM) return `${sets}×${rx.distanceM} m${side}`;
  return `${sets} 组`;
}

export function formatIntensity(i: Intensity | undefined): string {
  if (!i) return '';
  const numeric = [i.rpe && `RPE ${formatRange(i.rpe)}`, i.percent && `${formatRange(i.percent)}%`].filter(Boolean).join(' ');
  if (!i.text) return numeric;
  if (!numeric) return i.text;
  return i.text.length <= 2 ? `${numeric} ${i.text}` : `${numeric}，${i.text}`;
}

/** 2 分钟及以上用分钟，否则用秒：90–120 秒、2.5–3 分钟 */
export function formatRest(r: Range | undefined): string {
  if (!r) return '';
  if (r.min >= 120) return `${formatRange({ min: r.min / 60, max: r.max / 60 })} 分钟`;
  return `${formatRange(r)} 秒`;
}
