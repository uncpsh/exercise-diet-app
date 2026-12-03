/** 首次渲染后下一帧变 true：让 CSS 过渡从「空」开始播放（进度条从 0 伸长到当前值） */
import { useEffect, useState } from 'react';

export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  return mounted;
}
