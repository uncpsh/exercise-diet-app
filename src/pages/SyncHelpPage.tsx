/** 「手动同步帮助」：今天没同步时从睡眠卡片点进来 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { SYNC_ERROR_TEXT, syncHealth } from '../lib/healthSync';
import { Button, Card } from '../ui/primitives';

export function SyncHelpPage() {
  const navigate = useNavigate();
  const settings = useLiveQuery(() => db.settings.get('singleton'));
  const [msg, setMsg] = useState<string | null>(null);
  const hasToken = !!settings?.sync.token;
  return (
    <main className="space-y-4 px-4 pt-safe pb-4">
      <header className="flex items-center gap-2 pt-4">
        <button type="button" onClick={() => navigate(-1)} className="press min-h-11 min-w-11 rounded-xl text-2xl text-slate-600" aria-label="返回">
          ‹
        </button>
        <h1 className="text-2xl font-bold text-ink">手动同步</h1>
      </header>
      <Card className="space-y-2 text-slate-700">
        <h2 className="font-semibold text-ink">今天还没同步？</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>
            打开 iPhone 上的<b>「快捷指令」</b>app，点一下<b>「同步健康数据」</b>。看到「已保存」就成功了。
          </li>
          <li>回到这个 App，会自动拉取；也可以点下面的「立即同步」。</li>
        </ol>
        <p className="text-xs text-slate-500">平时每天早上关闹钟时会自动运行。锁屏时 iPhone 不允许读取健康数据，所以不用定时触发。</p>
      </Card>
      <Card className="space-y-2 text-sm text-slate-700">
        <h2 className="font-semibold text-ink">还没设置快捷指令</h2>
        <p>按项目里的 SHORTCUT.md 一步一步搭建，大约 10 分钟。搭好后在设置页填同步令牌。</p>
        <p className="text-xs text-slate-500">没有手表数据也没关系：点睡眠卡片可以手动填入睡和起床时间。</p>
      </Card>
      {hasToken ? (
        <Button
          variant="primary"
          size="lg"
          block
          onClick={async () => {
            setMsg('同步中…');
            const r = await syncHealth({ force: true });
            setMsg(r.ok === true ? (r.lastReceivedAt ? '同步完成。' : '服务器上还没有数据，先运行一次快捷指令。') : r.ok === false ? (r.detail ?? SYNC_ERROR_TEXT[r.error]) : null);
          }}
        >
          立即同步
        </Button>
      ) : (
        <Link to="/settings#sync" className="flex min-h-14 w-full items-center justify-center rounded-xl bg-ink text-lg font-medium text-white">
          去设置填同步令牌
        </Link>
      )}
      {msg && (
        <p className="text-center text-sm text-slate-700" role="status">
          {msg}
        </p>
      )}
    </main>
  );
}
