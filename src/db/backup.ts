/** 导出 / 导入 / 清除全部数据（设置页）。导入前整份校验，校验不过不动现有数据。 */
import { db, ensureSettings } from '.';
import { BACKUP_FORMAT, BACKUP_VERSION, BackupSchema, type Backup } from '../schema/userData';
import { upgradeBackupJson } from './upgrade';
import { todayLocal } from '../lib/date';

const byKey = <T,>(key: (x: T) => string) => (a: T, b: T) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);

export async function exportBackup(): Promise<Backup> {
  const [sessions, setLogs, basketballLogs, readinessLogs, bodyWeights, meals, settings, dayMoves, programs, myFoods, waterLogs, healthDaily] = await Promise.all([
    db.sessions.toArray(),
    db.setLogs.toArray(),
    db.basketballLogs.toArray(),
    db.readinessLogs.toArray(),
    db.bodyWeights.toArray(),
    db.meals.toArray(),
    db.settings.toArray(),
    db.dayMoves.toArray(),
    db.programs.toArray(),
    db.myFoods.toArray(),
    db.waterLogs.toArray(),
    db.healthDaily.toArray(),
  ]);
  const id = byKey<{ id: string }>((x) => x.id);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    tables: {
      sessions: sessions.sort(id),
      setLogs: setLogs.sort(id),
      basketballLogs: basketballLogs.sort(id),
      readinessLogs: readinessLogs.sort(id),
      bodyWeights: bodyWeights.sort(byKey((x) => x.date)),
      meals: meals.sort(id),
      // 同步令牌只留在这台设备上，不写进备份文件
      settings: settings.map((s) => ({ ...s, sync: { ...s.sync, token: null } })),
      dayMoves: dayMoves.sort(id),
      programs: programs.sort(id),
      myFoods: myFoods.sort(id),
      waterLogs: waterLogs.sort(id),
      healthDaily: healthDaily.sort(byKey((x) => x.date)),
    },
  };
}

export async function downloadBackup(): Promise<string> {
  const backup = await exportBackup();
  const name = `训练饮食备份-${todayLocal()}.json`;
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export function parseBackup(text: string): { ok: true; backup: Backup } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: '文件不是合法的 JSON。' };
  }
  // 第一版导出的文件先升级成第二版格式
  const result = BackupSchema.safeParse(upgradeBackupJson(json));
  if (!result.success) {
    const issue = result.error.issues[0];
    return { ok: false, error: `不是这个 App 导出的备份文件（${issue ? `${issue.path.join('.')}：${issue.message}` : '格式不对'}）。` };
  }
  return { ok: true, backup: result.data };
}

const TABLES = () => [
  db.sessions,
  db.setLogs,
  db.basketballLogs,
  db.readinessLogs,
  db.bodyWeights,
  db.meals,
  db.settings,
  db.dayMoves,
  db.programs,
  db.myFoods,
  db.waterLogs,
  db.healthDaily,
];

/** 覆盖导入：在一个事务里清空再写入，失败则全部回滚。这台设备上的同步令牌保留（备份里没有令牌） */
export async function importBackup(backup: Backup): Promise<void> {
  const t = backup.tables;
  const currentToken = (await db.settings.get('singleton'))?.sync.token ?? null;
  await db.transaction('rw', TABLES(), async () => {
    for (const table of TABLES()) await table.clear();
    await db.sessions.bulkAdd(t.sessions);
    await db.setLogs.bulkAdd(t.setLogs);
    await db.basketballLogs.bulkAdd(t.basketballLogs);
    await db.readinessLogs.bulkAdd(t.readinessLogs);
    await db.bodyWeights.bulkAdd(t.bodyWeights);
    await db.meals.bulkAdd(t.meals);
    await db.settings.bulkAdd(t.settings.map((s) => ({ ...s, sync: { ...s.sync, token: s.sync.token ?? currentToken } })));
    await db.dayMoves.bulkAdd(t.dayMoves);
    await db.programs.bulkAdd(t.programs);
    await db.myFoods.bulkAdd(t.myFoods);
    await db.waterLogs.bulkAdd(t.waterLogs);
    await db.healthDaily.bulkAdd(t.healthDaily);
  });
  await ensureSettings();
}

export async function clearAllData(): Promise<void> {
  await db.transaction('rw', TABLES(), async () => {
    for (const table of TABLES()) await table.clear();
  });
  await ensureSettings();
}
