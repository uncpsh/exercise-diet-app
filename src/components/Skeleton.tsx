/**
 * 骨架屏：只用在图表和照片第一次加载的时候。高光条横向扫过（只动 transform）。
 */
import { useState } from 'react';

export function Skeleton({ className = '', label = '加载中' }: { className?: string; label?: string }) {
  return <div className={`skel rounded-xl ${className}`} role="status" aria-label={label} />;
}

/** 已经显示过的照片：再次出现时不再显示骨架 */
const loaded = new Set<string>();

export function Photo({ src, alt = '', className = '' }: { src: string; alt?: string; className?: string }) {
  const [ready, setReady] = useState(() => loaded.has(src));
  return (
    <span className={`relative block overflow-hidden ${className} ${ready ? '' : 'skel'}`}>
      <img
        src={src}
        alt={alt}
        decoding="async"
        onLoad={() => {
          loaded.add(src);
          setReady(true);
        }}
        className={`h-full w-full object-cover transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}
      />
    </span>
  );
}
