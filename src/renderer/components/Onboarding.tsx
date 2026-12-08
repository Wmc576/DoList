import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { api } from '../api';
import type { Settings } from '../../shared/types';

interface Props { settings: Settings; onClose(): void; }

/** 引导步骤：只依赖稳定的 data-guide 标记定位，不使用 class 或 nth-child */
const STEPS = [
  { anchor: 'nav-todos', title: '待办清单', desc: '所有事项都在这里：输入标题回车即可添加，支持截止日期、分类、优先级与重复。' },
  { anchor: 'add', title: '新建一条事项', desc: '标题里可以直接写「周五交材料 !高 #工作」，会自动解析成日期、优先级和分类。' },
  { anchor: 'nav-smart', title: '截图就能录', desc: '把群通知或表格截个图，自动识别文字并拆成多条待办，勾选后一次保存。' },
  { anchor: 'nav-calendar', title: '校历与本周节奏', desc: '按周查看教学周与节假日，右侧能看到每周待办和完成率。' },
  { anchor: 'nav-settings', title: '设置提醒与外观', desc: '每日/每周汇总提醒、截图快捷键、主题与 AI 识别都在这里，改完自动保存。' },
];

interface Hole { top: number; left: number; width: number; height: number; }
interface Bubble { top: number; left: number; side: 'left' | 'right' | 'top' | 'bottom'; arrow: number; }

const PAD = 6;
const GAP = 14;
const EDGE = 12;
const BUBBLE_W = 288;

function rectToHole(r: DOMRect, vw: number, vh: number): Hole {
  const left = Math.max(EDGE, r.left - PAD);
  const top = Math.max(EDGE, r.top - PAD);
  const right = Math.min(vw - EDGE, r.right + PAD);
  const bottom = Math.min(vh - EDGE, r.bottom + PAD);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** 气泡优先放在高亮右侧，其次左侧，再其次下方/上方，并夹在视口内 */
function placeBubble(hole: Hole | null, vw: number, vh: number, bubbleH: number): Bubble {
  const bw = Math.min(BUBBLE_W, vw - EDGE * 2);
  const bh = Math.max(96, bubbleH || 160);
  const clamp = (v: number, min: number, max: number) => (max < min ? min : Math.max(min, Math.min(v, max)));
  // 找不到锚点时退化为屏幕居中，绝不把引导卡死在"什么都没有"的状态
  if (!hole) return { top: clamp(vh / 2 - bh / 2, EDGE, vh - bh - EDGE), left: clamp(vw / 2 - bw / 2, EDGE, vw - bw - EDGE), side: 'bottom', arrow: bw / 2 - 6 };

  const holeCx = hole.left + hole.width / 2;
  const holeCy = hole.top + hole.height / 2;
  if (hole.left + hole.width + GAP + bw <= vw - EDGE) {
    const top = clamp(holeCy - bh / 2, EDGE, vh - bh - EDGE);
    return { top, left: hole.left + hole.width + GAP, side: 'left', arrow: clamp(holeCy - top, 14, bh - 26) };
  }
  if (hole.left - GAP - bw >= EDGE) {
    const top = clamp(holeCy - bh / 2, EDGE, vh - bh - EDGE);
    return { top, left: hole.left - GAP - bw, side: 'right', arrow: clamp(holeCy - top, 14, bh - 26) };
  }
  if (hole.top + hole.height + GAP + bh <= vh - EDGE) {
    const left = clamp(holeCx - bw / 2, EDGE, vw - bw - EDGE);
    return { top: hole.top + hole.height + GAP, left, side: 'top', arrow: clamp(holeCx - left, 14, bw - 26) };
  }
  const left = clamp(holeCx - bw / 2, EDGE, vw - bw - EDGE);
  return { top: Math.max(EDGE, hole.top - GAP - bh), left, side: 'bottom', arrow: clamp(holeCx - left, 14, bw - 26) };
}

export default function Onboarding({ settings, onClose }: Props) {
  const [index, setIndex] = useState(0);
  const [hole, setHole] = useState<Hole | null>(null);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [bubbleH, setBubbleH] = useState(0);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(false);
  const skippedRef = useRef(-1);

  const finish = useCallback(async () => {
    if (doneRef.current) return;
    doneRef.current = true;
    try { await api().setSettings({ ...settings, onboarded: true }); } catch { /* 写回失败也不阻塞关闭 */ }
    onClose();
  }, [settings, onClose]);

  // 首次绘制完成后再量：等字体与面板入场动画落定，避免量到动画中途的位置
  useEffect(() => {
    let cancelled = false;
    let raf1 = 0, raf2 = 0;
    const timers: number[] = [];
    const anchorEl = () => {
      const step = STEPS[index];
      return step ? document.querySelector<HTMLElement>('[data-guide="' + step.anchor + '"]') : null;
    };
    const measure = () => {
      if (cancelled) return;
      const el = anchorEl();
      if (!el) {
        // 锚点可能不在当前页面（例如从设置里重看引导），非末页自动跳到下一步
        if (index < STEPS.length - 1 && skippedRef.current !== index) {
          skippedRef.current = index;
          setIndex(index + 1);
        } else {
          setHole(null);
        }
        return;
      }
      setHole(rectToHole(el.getBoundingClientRect(), window.innerWidth, window.innerHeight));
    };
    // 目标在滚动容器里时先滚到可见区域，再在下一帧量，避免高亮框落在屏幕外
    const reveal = () => {
      if (cancelled) return;
      const el = anchorEl();
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < EDGE || r.bottom > window.innerHeight - EDGE) {
        el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
        window.requestAnimationFrame(measure);
      }
    };
    const settle = () => {
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(measure);
      });
      // 入场动画约 320ms，结束后补量一次，保证高亮框不偏
      timers.push(window.setTimeout(() => { reveal(); measure(); }, 120), window.setTimeout(measure, 380));
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(settle).catch(settle);
    else settle();

    const onViewportChange = () => measure();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    // capture 才能收到内部滚动容器（.content）的滚动
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      timers.forEach(t => window.clearTimeout(t));
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('orientationchange', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [index]);

  // 高亮位置变了就重算气泡落点
  useLayoutEffect(() => {
    setBubble(placeBubble(hole, window.innerWidth, window.innerHeight, bubbleH));
  }, [hole, bubbleH]);

  // 气泡真实高度回填，让垂直居中与箭头位置更准
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    const h = el.getBoundingClientRect().height;
    if (h > 0 && Math.abs(h - bubbleH) > 1) setBubbleH(h);
  }, [bubble, bubbleH]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { void finish(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finish]);

  const step = STEPS[index];
  const last = index >= STEPS.length - 1;
  const next = () => { if (last) void finish(); else setIndex(i => i + 1); };

  const arrowStyle: CSSProperties = bubble ? ({
    left: bubble.side === 'left' ? -6 : bubble.side === 'right' ? 'auto' : bubble.arrow,
    right: bubble.side === 'right' ? -6 : undefined,
    top: bubble.side === 'top' ? -6 : bubble.side === 'bottom' ? 'auto' : bubble.arrow,
    bottom: bubble.side === 'bottom' ? -6 : undefined,
    boxShadow: bubble.side === 'right' || bubble.side === 'bottom'
      ? '2px 2px 4px rgba(10,16,28,.05)' : '-2px -2px 4px rgba(10,16,28,.05)',
  }) : {};

  return (
    <div className="guide-layer" role="dialog" aria-modal="true" aria-label="新手引导">
      {/* 只挡不关：其余区域一律不可穿透 */}
      <div className="guide-blocker" onClick={e => e.stopPropagation()} />
      {hole && (
        <div
          className="guide-hole"
          style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
          role="button"
          tabIndex={0}
          aria-label={'下一步：' + step.title}
          onClick={next}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); next(); } }}
        />
      )}
      {bubble && (
        <div ref={bubbleRef} className="guide-bubble" style={{ top: bubble.top, left: bubble.left, width: Math.min(BUBBLE_W, window.innerWidth - EDGE * 2) }}>
          {hole && <div className="guide-arrow" style={arrowStyle} />}
          <div className="guide-title">{step.title}</div>
          <div className="guide-desc">{step.desc}</div>
          <div className="guide-foot">
            <div className="guide-dots" aria-hidden="true">
              {STEPS.map((s, i) => <span key={s.anchor} className={'guide-dot' + (i === index ? ' active' : '')} />)}
              <span className="guide-count">{index + 1}/{STEPS.length}</span>
            </div>
            <button className="guide-btn" onClick={() => void finish()}>跳过</button>
            <button className="guide-btn primary" onClick={next}>{last ? '完成' : '下一步'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
