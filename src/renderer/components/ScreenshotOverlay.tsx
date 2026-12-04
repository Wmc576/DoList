import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CheckIcon, CloseIcon, MonitorIcon } from './Icons';

interface Rect { x: number; y: number; width: number; height: number }

export default function ScreenshotOverlay() {
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [realtime, setRealtime] = useState(false);
  const rectRef = useRef<Rect | null>(null);

  useEffect(() => {
    document.body.className = 'screenshot';
    api().onShotImage((url) => setPreview(url));
    api().onShotRealtime((v) => setRealtime(v));
  }, []);

  const finish = (r: Rect | null) => { rectRef.current = r; setRect(r); };

  const onDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.shot-tools')) return;
    const p = { x: e.clientX, y: e.clientY };
    setStart(p);
    finish({ x: p.x, y: p.y, width: 0, height: 0 });
  };
  const onMove = (e: React.MouseEvent) => {
    if (!start) return;
    finish({
      x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY),
      width: Math.abs(e.clientX - start.x), height: Math.abs(e.clientY - start.y),
    });
  };
  const onUp = () => {
    setStart(null);
    const r = rectRef.current;
    if (r && (r.width < 6 || r.height < 6)) finish(null);
  };

  const confirm = () => {
    const r = rectRef.current;
    if (r && r.width >= 6 && r.height >= 6) api().shotCommit(r);
    else api().shotCancel();
  };
  const cancel = () => api().shotCancel();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel();
      if (e.key === 'Enter') confirm();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const r = rect && rect.width > 0 && rect.height > 0 ? rect : null;

  return (
    <div className="shot-mask" onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp}>
      {preview && <img className="shot-preview" src={preview} alt="" draggable={false} />}
      {!preview && !realtime && <div className="shot-loading">正在准备画面…</div>}
      <div className="shot-tip"><MonitorIcon size={14} style={{ display: 'inline-block', verticalAlign: '-2px', marginRight: 6 }} />拖动框选要识别的区域 · 回车确认 · Esc 取消{realtime ? ' · 实时画面' : ''}</div>
      {r && (
        <>
          <div className="shot-box" style={{ left: r.x, top: r.y, width: r.width, height: r.height }}>
            <span className="shot-size">{Math.round(r.width)} × {Math.round(r.height)}</span>
          </div>
          <div className="shot-tools" style={{ left: Math.min(r.x + r.width - 72, window.innerWidth - 90), top: Math.min(r.y + r.height + 8, window.innerHeight - 46) }}>
            <button className="ok" title="确认截图" onClick={confirm}><CheckIcon size={16} /></button>
            <button title="取消" onClick={cancel}><CloseIcon size={16} /></button>
          </div>
        </>
      )}
    </div>
  );
}
