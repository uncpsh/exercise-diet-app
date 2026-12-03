/**
 * 一键导入预置计划：选从哪个周一开始 → 校验 → 存进本机 → 切换过去并刷新。
 * 和「从文件导入」走同一条路（db.programs + activeProgramId），之前的记录都保留。
 */
import { useState } from 'react';
import { db, updateSettings } from '../db';
import { program } from '../data/program';
import { PRESETS, shiftProgramStart, startChoices, type Preset } from '../data/presets';
import { addDays, shortDate, todayLocal, weekdayLabel } from '../lib/date';
import { parseProgram, ProgramValidationError } from '../schema/validateProgram';
import { Button, Segmented, Sheet } from '../ui/primitives';

/** 还没切换过去的预置计划 */
export const availablePresets = () => PRESETS.filter((p) => p.id !== program.id);

export function PresetImportSheet({ preset, onClose }: { preset: Preset | null; onClose: () => void }) {
  const today = todayLocal();
  const { thisMonday, nextMonday } = startChoices(today);
  // 周一到周四默认从本周一开始（今天就能练），周五到周日默认下周一
  const [start, setStart] = useState<'this' | 'next'>(() => (Date.parse(today) - Date.parse(thisMonday) <= 3 * 86_400_000 ? 'this' : 'next'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const monday = start === 'this' ? thisMonday : nextMonday;

  async function doImport() {
    if (!preset) return;
    setBusy(true);
    setError(null);
    try {
      const data = shiftProgramStart(await preset.load(), monday);
      const parsed = parseProgram(data);
      await db.programs.put({ id: parsed.id, data, importedAt: Date.now() });
      await updateSettings({ activeProgramId: parsed.id });
      location.assign('/');
    } catch (e) {
      setError(e instanceof ProgramValidationError ? e.issues.slice(0, 3).join('；') : '导入失败，请再试一次。');
      setBusy(false);
    }
  }

  return (
    <Sheet open={!!preset} onClose={onClose} title={preset ? `导入「${preset.name}」` : '导入计划'}>
      {preset && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">{preset.summary}</p>
          <div className="space-y-2">
            <p className="text-sm font-medium text-ink">从哪天开始</p>
            <Segmented
              label="开始日期"
              value={start}
              onChange={setStart}
              options={[
                { value: 'this', label: `本周一 ${shortDate(thisMonday)}` },
                { value: 'next', label: `下周一 ${shortDate(nextMonday)}` },
              ]}
            />
            <p className="text-xs text-slate-500" data-testid="preset-range">
              {shortDate(monday)}（周一）– {shortDate(addDays(monday, preset.weeks * 7 - 1))}
              {start === 'this' && today !== thisMonday && `，今天是第 1 周${weekdayLabel(today)}，本周已经过去的训练日不用补`}
            </p>
          </div>
          {error && <p className="text-sm text-rose-700">{error}</p>}
          <Button variant="primary" size="lg" block disabled={busy} onClick={doImport}>
            {busy ? '正在导入…' : '导入并开始'}
          </Button>
          <p className="text-xs text-slate-500">之前的训练、饮食和篮球记录都会保留；以后可以在设置里切回原来的计划。</p>
        </div>
      )}
    </Sheet>
  );
}
