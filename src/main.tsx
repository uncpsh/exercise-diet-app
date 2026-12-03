import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { unstable_HistoryRouter as HistoryRouter } from 'react-router';
import { registerSW } from 'virtual:pwa-register';
import { db } from './db';
import { bundledProgram, setActiveProgram } from './data/program';
import { parseProgram } from './schema/validateProgram';
import { installSpringVars } from './lib/motion';
import { history } from './lib/router';
import './index.css';

registerSW({ immediate: true });
// 弹簧曲线写成 CSS 变量（linear()），按钮回弹、弹层、换页都用它
installSpringVars();

/** 设置里导入过别的计划时，先切换到那份计划，再加载界面 */
async function loadActiveProgram() {
  try {
    const settings = await db.settings.get('singleton');
    if (!settings || settings.activeProgramId === bundledProgram.id) return;
    const record = await db.programs.get(settings.activeProgramId);
    if (record) setActiveProgram(parseProgram(record.data));
  } catch (e) {
    console.error('导入的计划读取失败，改用内置计划', e);
  }
}

async function boot() {
  await loadActiveProgram();
  const { default: App } = await import('./App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {/* 自己的 history：换页时套上 View Transition（推入 / 返回滑动） */}
      <HistoryRouter history={history}>
        <App />
      </HistoryRouter>
    </StrictMode>,
  );
}

void boot();
