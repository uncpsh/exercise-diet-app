/** 设置：个人信息与目标、饮食系数、加重步长、缩略图、导出 / 导入、计划、清除数据（SPEC 第 6 节） */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, updateSettings } from '../db';
import { bundledProgram, program } from '../data/program';
import { clearAllData, downloadBackup, importBackup, parseBackup } from '../db/backup';
import { fetchAiStatus, type AiStatus } from '../lib/aiClient';
import { shortDate } from '../lib/date';
import { GOAL_LABEL, LOAD_LABEL } from '../domain/diet';
import { incrementFor } from '../domain/progression';
import { parseProgram, ProgramValidationError } from '../schema/validateProgram';
import { ProfileForm } from '../components/ProfileForm';
import type { LoadType } from '../schema/program';
import type { Backup, Profile, Settings } from '../schema/userData';
import { Button, Card, NumberInput, Sheet } from '../ui/primitives';

function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <Card className="space-y-3">
      <h2 id={id} className="font-semibold text-ink">
        {title}
      </h2>
      {children}
    </Card>
  );
}

export function SettingsPage() {
  const settings = useLiveQuery(() => db.settings.get('singleton'));
  const [ai, setAi] = useState<AiStatus | 'checking'>('checking');
  useEffect(() => {
    void fetchAiStatus().then(setAi);
  }, []);
  // 数据区不依赖 settings：清除 / 导入时 settings 会短暂为空，不能让它卸载丢掉提示
  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="pt-4">
        <h1 className="text-2xl font-bold text-ink">设置</h1>
      </header>
      {settings ? <SettingsSections settings={settings} ai={ai} /> : <p className="text-slate-500">加载中…</p>}
      <DataSection />
      {settings && <ProgramSection settings={settings} />}
    </main>
  );
}

function SettingsSections({ settings, ai }: { settings: Settings; ai: AiStatus | 'checking' }) {
  return (
    <>
      <ProfileSection profile={settings.profile} />
      <DietFactorsSection settings={settings} />
      <IncrementSection settings={settings} />
      <Section title="照片">
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span>
            <span className="block">保存小缩略图</span>
            <span className="block text-xs text-slate-500">拍照记录时原图不保存，只留一张很小的缩略图</span>
          </span>
          <input type="checkbox" className="h-6 w-6 accent-[var(--color-accent)]" checked={settings.saveThumbnails} onChange={(e) => updateSettings({ saveThumbnails: e.target.checked })} aria-label="保存小缩略图" />
        </label>
      </Section>
      <Section title="AI 饮食估算">
        <p className="text-sm text-slate-600" data-testid="ai-setting-status">
          {ai === 'checking' ? '检查中…' : ai === 'ready' ? '已配置，可以拍照或文字估算。' : ai === 'not_configured' ? '未配置：在 Vercel 环境变量里设置 ANTHROPIC_API_KEY 和 ANTHROPIC_MODEL（见 DEPLOY.md）。' : ai === 'offline' ? '现在离线。' : '暂时连不上估算服务。'}
        </p>
      </Section>
    </>
  );
}

function ProfileSection({ profile }: { profile: Profile | null }) {
  const [editing, setEditing] = useState(false);
  return (
    <Section title="个人信息与目标">
      {profile && !editing ? (
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-600">
            {profile.sex === 'male' ? '男' : '女'} · {profile.age} 岁 · {profile.heightCm} cm · {profile.weightKg} kg · 目标{GOAL_LABEL[profile.goal]}
          </p>
          <Button size="sm" onClick={() => setEditing(true)}>
            修改
          </Button>
        </div>
      ) : (
        <ProfileForm initial={profile} onSaved={() => setEditing(false)} />
      )}
      <p className="text-xs text-slate-500">体重优先用最近 7 天记录的平均值，没有记录时用这里的体重。</p>
    </Section>
  );
}

function FactorInput({ label, value, onSave, unit }: { label: string; value: number; onSave: (v: number) => void; unit?: string }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <label className="grid grid-cols-[1fr_7rem] items-center gap-2 text-sm">
      <span className="text-slate-700">{label}</span>
      <NumberInput
        label={label}
        value={v}
        unit={unit}
        onChange={(x) => {
          setV(x);
          const n = Number(x);
          if (n > 0 && n < 10) onSave(n);
        }}
      />
    </label>
  );
}

function DietFactorsSection({ settings }: { settings: Settings }) {
  const d = settings.diet;
  const save = (patch: Partial<Settings['diet']>) => updateSettings({ diet: { ...d, ...patch } });
  return (
    <Section title="饮食系数">
      <p className="text-xs text-slate-500">当天热量目标 = 基础代谢（Mifflin-St Jeor）× 负荷类型系数 × 目标系数</p>
      <div className="space-y-2">
        {(Object.keys(LOAD_LABEL) as LoadType[]).map((k) => (
          <FactorInput key={k} label={`${LOAD_LABEL[k]}日`} value={d.loadFactors[k] ?? 1} onSave={(v) => save({ loadFactors: { ...d.loadFactors, [k]: v } })} />
        ))}
      </div>
      <div className="space-y-2 border-t border-slate-100 pt-2">
        {(Object.keys(GOAL_LABEL) as Profile['goal'][]).map((k) => (
          <FactorInput key={k} label={`目标：${GOAL_LABEL[k]}`} value={d.goalFactors[k] ?? 1} onSave={(v) => save({ goalFactors: { ...d.goalFactors, [k]: v } })} />
        ))}
      </div>
      <div className="border-t border-slate-100 pt-2">
        <FactorInput label="蛋白质（每 kg 体重）" value={d.proteinPerKg} unit="g" onSave={(v) => save({ proteinPerKg: v })} />
      </div>
    </Section>
  );
}

const STEP_OPTIONS = [1, 1.25, 2.5, 5];

function IncrementSection({ settings }: { settings: Settings }) {
  const exercises = Object.entries(program.exercises).filter(([, e]) => e.autoProgress);
  return (
    <Section title="力量动作加重步长">
      <p className="text-xs text-slate-500">
        达标且末组 ≤ RPE 7 时，下次按这个步长加重。默认上肢 {program.rules.progression.incrementKg.upper.default} kg、下肢 {program.rules.progression.incrementKg.lower.default} kg。
      </p>
      <ul className="divide-y divide-slate-100">
        {exercises.map(([id, e]) => {
          const current = incrementFor(program, id, settings.incrementKg);
          return (
            <li key={id} className="flex min-h-12 items-center justify-between gap-2">
              <span className="text-sm">
                {e.name}
                <span className="ml-1 text-xs text-slate-400">{e.bodyRegion === 'upper' ? '上肢' : '下肢'}</span>
              </span>
              <select
                value={current}
                aria-label={`${e.name}加重步长`}
                onChange={(ev) => updateSettings({ incrementKg: { ...settings.incrementKg, [id]: Number(ev.target.value) } })}
                className="min-h-11 rounded-xl bg-white px-3 ring-1 ring-slate-200"
              >
                {STEP_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s} kg
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function DataSection() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clearStep, setClearStep] = useState<0 | 1 | 2>(0);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const parsed = parseBackup(await file.text());
    if (fileRef.current) fileRef.current.value = '';
    if (!parsed.ok) {
      setMessage(parsed.error);
      return;
    }
    setPending(parsed.backup);
  }

  return (
    <Section title="数据">
      <p className="text-xs text-slate-500">所有数据只存在这台设备的浏览器里。换手机或清理浏览器前先导出备份。</p>
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={async () => setMessage(`已导出 ${await downloadBackup()}`)}>导出 JSON</Button>
        <Button onClick={() => fileRef.current?.click()}>导入 JSON</Button>
      </div>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" aria-label="选择备份文件" data-testid="import-file" onChange={(e) => onFile(e.target.files?.[0])} />
      <Button variant="danger" block onClick={() => setClearStep(1)}>
        清除全部数据
      </Button>
      {message && (
        <p className="text-sm text-slate-700" role="status" data-testid="data-message">
          {message}
        </p>
      )}

      <Sheet open={!!pending} onClose={() => setPending(null)} title="导入备份">
        {pending && (
          <div className="space-y-4">
            <p className="text-slate-700">导入会覆盖这台设备上现有的全部数据（训练、饮食、篮球、体重、设置），不能撤销。</p>
            <p className="text-sm text-slate-500">
              备份里有 {pending.tables.sessions.length} 次训练、{pending.tables.meals.length} 餐、{pending.tables.basketballLogs.length} 次篮球、{pending.tables.bodyWeights.length} 条体重。
            </p>
            <Button
              variant="primary"
              size="lg"
              block
              onClick={async () => {
                await importBackup(pending);
                setPending(null);
                setMessage('导入完成。');
              }}
            >
              覆盖并导入
            </Button>
            <Button block onClick={() => setPending(null)}>
              取消
            </Button>
          </div>
        )}
      </Sheet>

      <Sheet open={clearStep > 0} onClose={() => setClearStep(0)} title="清除全部数据">
        <div className="space-y-4">
          <p className="text-slate-700">{clearStep === 1 ? '会删除这台设备上的全部训练、饮食、篮球和体重记录，以及设置。建议先导出备份。' : '再确认一次：真的要清除全部数据吗？这一步不能撤销。'}</p>
          <Button
            variant="danger"
            size="lg"
            block
            onClick={async () => {
              if (clearStep === 1) return setClearStep(2);
              await clearAllData();
              setClearStep(0);
              setMessage('已清除全部数据。');
            }}
          >
            {clearStep === 1 ? '继续' : '确认清除'}
          </Button>
          <Button block onClick={() => setClearStep(0)}>
            取消
          </Button>
        </div>
      </Sheet>
    </Section>
  );
}

function ProgramSection({ settings }: { settings: Settings }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const usingBundled = program.id === bundledProgram.id;

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const data: unknown = JSON.parse(await file.text());
      const parsed = parseProgram(data);
      if (!confirm(`导入并切换到「${parsed.name}」（${parsed.startDate} – ${parsed.endDate}）？之前的记录会保留。`)) return;
      await db.programs.put({ id: parsed.id, data, importedAt: Date.now() });
      await updateSettings({ activeProgramId: parsed.id });
      location.reload();
    } catch (e) {
      setError(e instanceof ProgramValidationError ? e.issues.slice(0, 5).join('；') : '文件不是合法的计划 JSON。');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <Section title="训练计划" id="program">
      <p className="text-sm text-slate-600">
        当前：{program.name}（{shortDate(program.startDate)} – {shortDate(program.endDate)}，{program.weeks.length} 周）
      </p>
      <Button block onClick={() => fileRef.current?.click()}>
        导入新计划
      </Button>
      {!usingBundled && (
        <Button
          block
          variant="ghost"
          onClick={async () => {
            await updateSettings({ activeProgramId: bundledProgram.id });
            location.reload();
          }}
        >
          切回内置计划
        </Button>
      )}
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" aria-label="选择计划文件" onChange={(e) => onFile(e.target.files?.[0])} />
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <p className="text-xs text-slate-500">计划文件格式见项目里的 src/data/program.json；导入前会完整校验。{settings.activeProgramId !== program.id && ' （设置里的计划没有找到，正在用内置计划）'}</p>
    </Section>
  );
}
