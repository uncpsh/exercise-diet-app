/** 记一笔计划外篮球（SPEC 4.6），含「替换本日」确认 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { program } from '../data/program';
import { db, replaceDayWithBasketball, saveBasketballLog } from '../db';
import { effectiveDay, primarySession, SETTLED_STATUSES } from '../domain/calendar';
import { triggersReplaceDay } from '../domain/stats';
import { localTimestamp, monthDayLabel, todayLocal, weekdayLabel, weekdayOf, type IsoDate } from '../lib/date';
import type { BasketballLog } from '../schema/userData';
import { Button, Field, NumberInput, ScorePicker, Segmented, Sheet } from '../ui/primitives';

interface OpenOptions {
  date?: IsoDate;
  type?: string;
  edit?: BasketballLog;
}

const Ctx = createContext<(o?: OpenOptions) => void>(() => {});

export function useBasketballSheet() {
  return useContext(Ctx);
}

export function BasketballProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<OpenOptions | null>(null);
  const open = useCallback((o: OpenOptions = {}) => setOpts(o), []);
  return (
    <Ctx.Provider value={open}>
      {children}
      {opts && <BasketballForm key={JSON.stringify(opts)} opts={opts} onClose={() => setOpts(null)} />}
    </Ctx.Provider>
  );
}

function BasketballForm({ opts, onClose }: { opts: OpenOptions; onClose: () => void }) {
  const rules = program.rules.basketball;
  const edit = opts.edit;
  const [date, setDate] = useState<IsoDate>(edit?.date ?? opts.date ?? todayLocal());
  const [type, setType] = useState<string>(edit?.type ?? opts.type ?? rules.types[0]!.id);
  const [minutes, setMinutes] = useState(String(edit?.durationMin ?? 90));
  const [rpe, setRpe] = useState<number | null>(edit?.rpe ?? null);
  const [intense, setIntense] = useState<'yes' | 'no'>(edit?.intenseFullCourt ? 'yes' : 'no');
  const [confirmReplace, setConfirmReplace] = useState<{ logId: string; week: number; dayId: string; dayLabel: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const valid = Number(minutes) > 0 && rpe !== null;
  const typeOptions = useMemo(() => rules.types.map((t) => ({ value: t.id, label: t.label })), [rules.types]);

  async function save() {
    if (!valid) return;
    const now = Date.now();
    const log = await saveBasketballLog({
      id: edit?.id,
      date,
      type,
      durationMin: Number(minutes),
      rpe: rpe!,
      intenseFullCourt: intense === 'yes',
      endedAt: edit?.endedAt ?? (date === todayLocal() ? now : localTimestamp(date, 20)),
      note: edit?.note ?? null,
    });
    const notes: string[] = [];
    const ff = rules.intenseFullCourtNextDay;
    if (log.intenseFullCourt && weekdayOf(date) === ff.triggerWeekday) notes.push(ff.notice ?? '明天（周六）的 RSA 与对抗会自动取消，改为恢复内容。');

    // 训练日已记高强度队训或比赛 → 提示替换本日
    const moves = await db.dayMoves.toArray();
    const eff = effectiveDay(program, date, moves);
    const day = eff?.dayId ? program.days[eff.dayId] : undefined;
    const session = primarySession(await db.sessions.where('date').equals(date).toArray(), date);
    const settled = session && (SETTLED_STATUSES.includes(session.status) || session.status === 'in_progress');
    if (eff && day?.kind === 'training' && !settled && triggersReplaceDay(rules.replaceTrainingDay, log)) {
      setNotice(notes.join(' ') || null);
      setConfirmReplace({ logId: log.id, week: eff.week, dayId: eff.dayId!, dayLabel: day.label });
      return;
    }
    if (notes.length) {
      setNotice(notes.join(' '));
      return;
    }
    onClose();
  }

  if (confirmReplace) {
    return (
      <Sheet open onClose={onClose} title="已记录篮球">
        <div className="space-y-4">
          <p className="text-base text-slate-700">
            {monthDayLabel(date)} 是训练日（{confirmReplace.dayLabel}）。{rules.replaceTrainingDay.message}
          </p>
          {notice && <p className="rounded-xl bg-ball-soft p-3 text-sm text-ink">{notice}</p>}
          <Button
            variant="primary"
            size="lg"
            block
            onClick={async () => {
              await replaceDayWithBasketball(date, confirmReplace.week, confirmReplace.dayId, confirmReplace.logId);
              onClose();
            }}
          >
            替换本日训练
          </Button>
          <Button block onClick={onClose}>
            不替换，照常训练
          </Button>
        </div>
      </Sheet>
    );
  }

  if (notice) {
    return (
      <Sheet open onClose={onClose} title="已记录篮球">
        <p className="mb-4 rounded-xl bg-ball-soft p-3 text-sm text-ink">{notice}</p>
        <Button variant="primary" block onClick={onClose}>
          好的
        </Button>
      </Sheet>
    );
  }

  return (
    <Sheet open onClose={onClose} title={edit ? '编辑篮球记录' : '记一笔篮球'}>
      <div className="space-y-5">
        <Field label="日期">
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="min-h-11 w-full rounded-xl bg-white px-3 ring-1 ring-slate-200"
            aria-label="日期"
          />
          <div className="text-xs text-slate-500">{weekdayLabel(date)}</div>
        </Field>
        <Field label="类型">
          <Segmented label="类型" value={type} options={typeOptions} onChange={setType} />
        </Field>
        <Field label="时长">
          <NumberInput label="时长（分钟）" value={minutes} onChange={setMinutes} unit="分钟" step="1" />
        </Field>
        <Field label="RPE（整体强度 0–10）">
          <ScorePicker label="篮球 RPE" value={rpe} onChange={setRpe} />
        </Field>
        <Field label="是否激烈全场">
          <Segmented
            label="是否激烈全场"
            value={intense}
            options={[
              { value: 'no', label: '不是' },
              { value: 'yes', label: '激烈全场' },
            ]}
            onChange={setIntense}
          />
        </Field>
        <Button variant="ball" size="lg" block disabled={!valid} onClick={save}>
          保存
        </Button>
      </div>
    </Sheet>
  );
}
