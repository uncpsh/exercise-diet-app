/**
 * 摄像头扫商品条码。iOS Safari 没有原生 BarcodeDetector，用 ZXing（纯 JS）。也可以手动输入条码数字。
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/primitives';

export function BarcodeScanner({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<'starting' | 'scanning' | 'unavailable'>('starting');
  const [manual, setManual] = useState('');
  const done = useRef(false);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('unavailable');
        return;
      }
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128]);
        const reader = new BrowserMultiFormatReader(hints);
        const controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, videoRef.current!, (result) => {
          if (result && !done.current) {
            done.current = true;
            controls.stop();
            onCode(result.getText());
          }
        });
        if (cancelled) controls.stop();
        else {
          stop = () => controls.stop();
          setStatus('scanning');
        }
      } catch {
        if (!cancelled) setStatus('unavailable');
      }
    }
    void start();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [onCode]);

  const code = manual.replace(/\D/g, '');
  return (
    <div className="space-y-3">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-900">
        <video ref={videoRef} className="h-full w-full object-cover" muted playsInline aria-label="扫码画面" />
        {status === 'scanning' && <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-ball/80" aria-hidden />}
        {status !== 'scanning' && (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80">
            {status === 'starting' ? '正在打开摄像头…' : '打不开摄像头（没有权限或设备不支持），请在下面手动输入条码数字。'}
          </p>
        )}
      </div>
      {status === 'scanning' && <p className="text-center text-sm text-slate-500">把条码放进框里，对准后会自动识别</p>}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length >= 6) onCode(code);
        }}
      >
        <input
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          inputMode="numeric"
          placeholder="手动输入条码数字"
          aria-label="条码数字"
          className="min-h-11 min-w-0 flex-1 rounded-xl bg-white px-3 tabular-nums ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-accent"
        />
        <Button type="submit" disabled={code.length < 6}>
          查询
        </Button>
      </form>
    </div>
  );
}
