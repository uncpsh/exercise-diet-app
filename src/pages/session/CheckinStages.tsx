/** 开练前状态检查：问卷 → 初步颜色 + 热身 → 热身感受 → 最终颜色（SPEC 4.2） */
import { useState } from 'react';
import { program } from '../../data/program';
import { saveReadinessLog, updateSession } from '../../db';
import { readinessReasons, type CheckinAnswers } from '../../domain/readiness';
import { formatDuration, sleepPrefill, watchAlertReasons } from '../../domain/health';
import { appDefaults } from '../../schema/appDefaults';
import { useHealth, type HealthView } from '../../hooks/useHealth';
import { formatRange } from '../../domain/format';
import type { ReadinessColor } from '../../schema/program';
import type { SessionData } from '../../hooks/useSessionData';
import { Button, Card, COLOR_STYLE, ColorChip, Field, ScorePicker, Segmented } from '../../ui/primitives';

const rules = program.rules.readiness;

export function CheckinStage({ data }: { data: SessionData }) {
  const health = useHealth(data.session.date);
  // 等健康数据读出来再显示问卷，预填值只在打开时算一次
  if (!health) return null;
  return <CheckinForm data={data} health={health} />;
}

function CheckinForm({ data, health }: { data: SessionData; health: HealthView }) {
  const { session } = data;
  const [prefill] = useState(() => sleepPrefill(health.history, session.date, appDefaults.health));
  const [alertReasons] = useState(() => watchAlertReasons(health.history, session.date, appDefaults.health));
  // 没有昨晚数据时不预填，让我自己选
  const [sleep, setSleep] = useState<CheckinAnswers['sleep'] | null>(prefill.answer);
  const [ignoreAlert, setIgnoreAlert] = useState(false);
  const [soreness, setSoreness] = useState<number | null>(null);
  const [pain, setPain] = useState<'no' | 'yes'>('no');
  const [ill, setIll] = useState<'no' | 'yes'>('no');

  async function submit() {
    if (soreness === null || sleep === null) return;
    const answers: CheckinAnswers = { sleep, soreness, painOrLimp: pain === 'yes', illOrSevereFatigue: ill === 'yes', warmupFeel: null, watchAlert: alertReasons.length > 0 && !ignoreAlert };
    const { color } = readinessReasons(rules, answers);
    const log = await saveReadinessLog({
      date: session.date,
      sessionId: session.id,
      sleep,
      soreness,
      painOrLimp: answers.painOrLimp,
      illOrSevereFatigue: answers.illOrSevereFatigue,
      warmupFeel: null,
      sleepPrefill: prefill.answer,
      sleepMinutes: prefill.minutes,
      watchAlert: alertReasons.length ? { reasons: alertReasons, ignored: ignoreAlert } : null,
      preliminaryColor: color,
      suggestedColor: null,
      finalColor: null,
    });
    await updateSession(session.id, { readinessLogId: log.id, stage: 'warmup' });
  }

  return (
    <Card className="space-y-5">
      <h2 className="text-lg font-semibold text-ink">开练前状态检查</h2>
      {alertReasons.length > 0 && (
        <div className={`rounded-xl p-3 text-sm ${ignoreAlert ? 'bg-slate-50 text-slate-500' : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'}`} role="status" data-testid="watch-alert">
          <p className="font-medium">⌚ 手表数据提示</p>
          <ul className="mt-1 space-y-0.5">
            {alertReasons.map((r) => (
              <li key={r} className={ignoreAlert ? 'line-through' : ''}>
                {r}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs">{ignoreAlert ? '已忽略，不影响今天的状态。' : '会作为 YELLOW 的条件之一。只是建议，最后颜色由你确认。'}</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => setIgnoreAlert((v) => !v)} aria-pressed={ignoreAlert}>
            {ignoreAlert ? '不忽略' : '忽略这条提示'}
          </Button>
        </div>
      )}
      <Field label="昨晚睡眠">
        {prefill.minutes !== null && (
          <p className="-mt-1 text-sm text-slate-600" data-testid="sleep-prefill">
            昨晚睡了 {formatDuration(prefill.minutes)}
            {prefill.baseline !== null && <span className="text-slate-500">（平时 {formatDuration(prefill.baseline)}）</span>}
            {prefill.reason && <span className="text-amber-800">，{prefill.reason}</span>}
            <span className="block text-xs text-slate-500">已按手表数据预选，不对可以改</span>
          </p>
        )}
        <Segmented
          label="昨晚睡眠"
          value={sleep}
          onChange={setSleep}
          options={[
            { value: 'normal', label: '接近平时' },
            { value: 'poor', label: '明显不足' },
          ]}
        />
      </Field>
      <Field label="腿部酸痛（0 = 完全不酸，10 = 非常酸）">
        <ScorePicker label="腿部酸痛" value={soreness} onChange={setSoreness} />
      </Field>
      <Field label="有没有疼痛改变动作，或者跛行？">
        <Segmented
          label="疼痛或跛行"
          value={pain}
          onChange={setPain}
          options={[
            { value: 'no', label: '没有' },
            { value: 'yes', label: '有' },
          ]}
        />
      </Field>
      <Field label="是否生病或严重疲劳？">
        <Segmented
          label="生病或严重疲劳"
          value={ill}
          onChange={setIll}
          options={[
            { value: 'no', label: '没有' },
            { value: 'yes', label: '是' },
          ]}
        />
      </Field>
      <Button variant="primary" size="lg" block disabled={soreness === null || sleep === null} onClick={submit}>
        下一步
      </Button>
    </Card>
  );
}

export function WarmupStage({ data }: { data: SessionData }) {
  const { session, readinessLog } = data;
  const day = program.days[session.dayId]!;
  const [warmedUp, setWarmedUp] = useState(false);
  const [feel, setFeel] = useState<'light' | 'heavy' | null>(null);
  const [choice, setChoice] = useState<ReadinessColor | null>(null);
  if (!readinessLog) return null;

  const base: CheckinAnswers = {
    sleep: readinessLog.sleep,
    soreness: readinessLog.soreness,
    painOrLimp: readinessLog.painOrLimp,
    illOrSevereFatigue: readinessLog.illOrSevereFatigue,
    warmupFeel: null,
    watchAlert: !!readinessLog.watchAlert && !readinessLog.watchAlert.ignored,
  };
  const prelim = readinessReasons(rules, base);
  const skipWarmup = prelim.color === 'RED';
  const final = readinessReasons(rules, { ...base, warmupFeel: feel });
  const ready = skipWarmup || feel !== null;
  const selected = choice ?? (ready ? final.color : null);

  async function confirm() {
    if (!selected) return;
    await saveReadinessLog({ ...readinessLog!, warmupFeel: feel, suggestedColor: final.color, finalColor: selected });
    await updateSession(session.id, { readiness: selected, stage: 'training', cursor: null });
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink">初步状态</h2>
          <ColorChip color={prelim.color} />
        </div>
        <p className="text-sm text-slate-600">{prelim.reasons.length ? prelim.reasons.join('、') : '睡眠、酸痛、疼痛都正常'}</p>
        {skipWarmup && <p className="text-sm text-slate-600">RED 不用热身，直接选今天怎么安排。</p>}
      </Card>

      {!skipWarmup && day.warmup && (
        <Card className="space-y-3">
          <h2 className="font-semibold text-ink">热身 {formatRange(day.warmup.durationMin)} 分钟</h2>
          {day.warmup.steps.length > 0 ? (
            <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-slate-700">
              {day.warmup.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-slate-600">按平时习惯热身 {formatRange(day.warmup.durationMin)} 分钟。</p>
          )}
          {!warmedUp && (
            <Button variant="primary" size="lg" block onClick={() => setWarmedUp(true)}>
              热身完成
            </Button>
          )}
        </Card>
      )}

      {(warmedUp || skipWarmup || !day.warmup) && (
        <Card className="space-y-4">
          {!skipWarmup && (
            <Field label="热身感受">
              <Segmented
                label="热身感受"
                value={feel}
                onChange={(v) => {
                  setFeel(v);
                  setChoice(null);
                }}
                options={[
                  { value: 'light', label: '轻快' },
                  { value: 'heavy', label: '沉重' },
                ]}
              />
            </Field>
          )}
          {ready && (
            <>
              <div>
                <p className="text-sm text-slate-600">
                  建议：<ColorChip color={final.color} />
                  <span className="ml-2">{final.reasons.join('、')}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">{rules.descriptions[final.color]}</p>
              </div>
              <div role="radiogroup" aria-label="今天的状态" className="grid grid-cols-3 gap-2">
                {(['GREEN', 'YELLOW', 'RED'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={selected === c}
                    onClick={() => setChoice(c)}
                    className={`min-h-12 rounded-xl text-sm font-semibold ring-2 ${selected === c ? `${COLOR_STYLE[c].solid} ring-transparent` : 'bg-white text-slate-600 ring-slate-200'}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <Button variant="primary" size="lg" block onClick={confirm}>
                {selected === 'RED' ? '确认 RED' : `按 ${selected} 开始训练`}
              </Button>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
