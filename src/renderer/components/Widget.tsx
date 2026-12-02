import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api';
import {
  BACKGROUND_STYLES, WIDGET_THEMES, daysLeft, formatDueLabel,
  type BackgroundStyle, type ExtractedTodo, type Settings, type Todo,
} from '../../shared/types';
import {
  CalendarIcon, CheckIcon, ChevronDown, CircleCheckIcon, FlagIcon, GithubIcon, GripIcon,
  LayersIcon, NoteIcon, PaletteIcon, PinIcon, PlusIcon, RepeatIcon, ScanIcon,
  SettingsIcon, TrashIcon, UndoIcon,
} from './Icons';
import { useI18n } from '../hooks/useI18n';

interface WeekInfo {
  week: { week: number; startDate: string; endDate: string; note: string };
  inSemester: boolean;
  message?: string;
}

interface CatApi {
  setOptions(options: Record<string, unknown>): void;
  mouseMoved(): void;
  destroy(): void;
}

declare global {
  interface Window {
    createCat?: (host: HTMLElement, options?: {
      coat?: string;
      sleepMinutes?: number;
      idleActions?: boolean;
      onError?: (message: string) => void;
    }) => CatApi | null;
  }
}

function statusOf(t: Todo): 'overdue' | 'near' | 'normal' {
  const d = daysLeft(t.dueDate);
  if (d < 0) return 'overdue';
  if (d <= 3) return 'near';
  return 'normal';
}

export default function Widget() {
  const t = useI18n();
  const [todos, setTodos] = useState<Todo[]>([]);
  const [weekInfo, setWeekInfo] = useState<WeekInfo | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showThemes, setShowThemes] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState('');
  const [scanResults, setScanResults] = useState<(ExtractedTodo & { selected: boolean })[] | null>(null);
  const [showUndo, setShowUndo] = useState(false);
  const [scanDockOpen, setScanDockOpen] = useState(false);
  const [petExpanded, setPetExpanded] = useState(false);
  const [widgetMode, setWidgetMode] = useState<Settings['widgetMode']>('pet');
  const [catFailed, setCatFailed] = useState(false);
  const dragId = useRef<string | null>(null);
  const petHostRef = useRef<HTMLDivElement>(null);
  const catApiRef = useRef<CatApi | null>(null);
  const didDrag = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const report = () => { if (rootRef.current) api().resizeWidget(rootRef.current.getBoundingClientRect().height); };
    report();
    const observer = new ResizeObserver(report);
    if (rootRef.current) observer.observe(rootRef.current);
    return () => observer.disconnect();
  });

  const load = async () => {
    const [t, w, s] = await Promise.all([api().getTodos(), api().getWeekInfo(), api().getSettings()]);
    setTodos(t); setWeekInfo(w); setSettings(s); setWidgetMode(s.widgetMode || 'pet');
  };

  useEffect(() => {
    api().setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    let idleTimer = window.setTimeout(() => document.body.classList.add('idle'), 30000);
    const wake = () => {
      document.body.classList.remove('idle');
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => document.body.classList.add('idle'), 30000);
    };
    window.addEventListener('mousemove', wake);
    load();
    api().onSettingsChanged((s) => { setSettings(s); setWidgetMode(s.widgetMode || 'pet'); });
    api().onWidgetExpanded((expanded) => {
      setPetExpanded(expanded);
      if (!expanded) { setScanDockOpen(false); setShowThemes(false); }
    });
    const timer = setInterval(load, 60000);
    return () => {
      clearInterval(timer);
      window.clearTimeout(idleTimer);
      window.removeEventListener('mousemove', wake);
    };
  }, []);

  useEffect(() => {
    const style = settings?.backgroundStyle ?? 'frost';
    document.body.className = `widget theme-${style} ${settings?.density === 'compact' ? 'density-compact' : ''} ${settings?.widgetSize === 'wide' ? 'widget-wide' : ''}`;
  }, [settings?.backgroundStyle, settings?.density, settings?.widgetSize]);

  useEffect(() => {
    const useCat = (settings?.petStyle || 'cat') === 'cat';
    if (!useCat) {
      catApiRef.current?.destroy();
      catApiRef.current = null;
      setCatFailed(false);
      return;
    }
    if (!window.createCat || !petHostRef.current) return;
    const timer = window.setTimeout(() => {
      try {
        const api = window.createCat!(petHostRef.current!, {
          coat: 'orange',
          sleepMinutes: 10,
          idleActions: true,
          onError: () => setCatFailed(true),
        });
        if (api) catApiRef.current = api;
        else setCatFailed(true);
      } catch { setCatFailed(true); }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      catApiRef.current?.destroy();
      catApiRef.current = null;
    };
  }, [settings?.petStyle]);

  const isOpen = widgetMode === 'card' || petExpanded;
  const showCat = widgetMode === 'pet' && (settings?.petStyle || 'cat') === 'cat' && !catFailed;
  const now = new Date();
  const dateStr = `${now.getMonth() + 1}月${now.getDate()}日 ${['周日','周一','周二','周三','周四','周五','周六'][now.getDay()]}`;
  const weekNum = weekInfo?.week?.week ?? '—';
  const themeLabel = BACKGROUND_STYLES.find(t => t.value === settings?.backgroundStyle)?.label ?? '晨雾蓝';

  const pinned = todos.filter(t => t.pinned);
  const visible = (pinned.length ? pinned : todos)
    .filter(t => !t.done && t.dueDate)
    .slice()
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.dueDate.localeCompare(b.dueDate))
    .slice(0, 8);
  const urgentCount = visible.filter(t => statusOf(t) !== 'normal').length;

  const widgetStyle = {
    '--bg-alpha': settings?.opacity ?? 0.86,
    '--overlay': settings?.backgroundStyle === 'night' ? 'rgba(18,24,36,.72)' : 'rgba(255,255,255,.80)',
    ...(settings?.backgroundStyle === 'custom' && settings.backgroundImage
      ? { backgroundImage: `linear-gradient(var(--overlay), var(--overlay)), url(${settings.backgroundImage})`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : {}),
  } as React.CSSProperties;

  const applyTheme = async (theme: BackgroundStyle) => {
    if (!settings) return;
    const next = { ...settings, backgroundStyle: theme, backgroundImage: theme === 'custom' ? settings.backgroundImage : '' };
    setSettings(next); setShowThemes(false); await api().setSettings(next);
  };

  const togglePin = async (t: Todo) => { setTodos(await api().updateTodo({ ...t, pinned: !t.pinned })); };
  const toggleDone = async (t: Todo) => { setTodos(await api().updateTodo({ ...t, done: true })); };
  const remove = async (t: Todo) => {
    setTodos(await api().deleteTodo(t.id)); setExpanded(null); setShowUndo(true);
    setTimeout(() => setShowUndo(false), 5000);
  };
  const undo = async () => { setTodos(await api().undoDelete()); setShowUndo(false); };
  const toggleSubtask = async (t: Todo, subId: string) => {
    const subtasks = (t.subtasks || []).map(s => s.id === subId ? { ...s, done: !s.done } : s);
    setTodos(await api().updateTodo({ ...t, subtasks }));
  };

  const reorder = async (targetId: string) => {
    const from = dragId.current;
    if (!from || from === targetId) return;
    const ids = visible.map(t => t.id);
    const i = ids.indexOf(from); const j = ids.indexOf(targetId);
    if (i < 0 || j < 0) return;
    ids.splice(i, 1); ids.splice(j, 0, from);
    setTodos(await api().reorderTodos(ids));
    dragId.current = null; setDragOver(null);
  };

  const runScan = async () => {
    if (scanning) return;
    setScanning(true); setScanNotice('正在唤起截图…'); setScanResults(null);
    try {
      const image = await api().widgetScan();
      if (!image) { setScanNotice('已取消截图'); setScanning(false); return; }
      setScanNotice('正在本地识别文字…');
      const text = await api().ocrImage(image);
      const items = text ? await api().extractTodos(text, image) : [];
      setScanResults(items.map(item => ({ ...item, selected: true })));
      setScanNotice(items.length ? `识别到 ${items.length} 项，请确认后保存` : '未识别到事项，可重新截图或手动添加');
    } catch (e: any) { setScanNotice(e.message || '扫描失败，请重试'); }
    finally { setScanning(false); }
  };

  const saveScan = async () => {
    if (!scanResults) return;
    for (const item of scanResults) {
      if (!item.selected || !item.title.trim()) continue;
      await api().addTodo({
        id: `${Date.now()}-${Math.random()}`, title: item.title.trim(),
        dueDate: item.dueDate, category: item.category, priority: item.priority, note: item.note,
        done: false, createdAt: Date.now(),
      });
    }
    setScanResults(null); setScanNotice('已保存到待办'); await load();
    setTimeout(() => setScanNotice(''), 1800);
  };

  return (
    <div ref={rootRef}
      className={`widget-root ${isOpen ? 'is-expanded' : 'is-collapsed'}`}>
      <button className={`pet ${showCat ? 'pet-cat' : ''}`} aria-label="展开待办小窗" title="悬停展开待办小窗"
        onMouseMove={() => catApiRef.current?.mouseMoved()}
        onMouseUp={() => api().widgetDragEnd()}>
        {showCat ? <div ref={petHostRef} className="pet-cat-host" /> : <CalendarIcon size={16} />}
        <span className="pet-week">{weekNum}</span>
        {urgentCount > 0 && <span className="pet-badge">{urgentCount}</span>}
      </button>
      <div className="widget" style={widgetStyle}>
      <div className="widget-header">
        <div className="widget-top" onMouseUp={() => api().widgetDragEnd()}>
          <div className="widget-week"><CalendarIcon size={15} />第 {weekNum} 周</div>
          <div className="widget-top-right">
            <span className="widget-date">{dateStr}</span>
            <button className="icon-btn theme-toggle" aria-label="切换主题" title={`切换主题（当前：${themeLabel}）`}
              onClick={() => setShowThemes(v => !v)}><PaletteIcon size={14} /></button>
          </div>
        </div>
        <div className={`widget-theme-row ${showThemes ? 'open' : ''}`}>
          {WIDGET_THEMES.map(t => {
            const info = BACKGROUND_STYLES.find(x => x.value === t)!;
            return (
              <button key={t} className={`theme-dot swatch-${t} ${settings?.backgroundStyle === t ? 'selected' : ''}`}
                aria-label={`主题：${info.label}`} title={info.label} onClick={() => applyTheme(t)}><span /></button>
            );
          })}
        </div>
        <div className="widget-sub">
          <span className="widget-sub-title"><LayersIcon size={12} />{pinned.length ? '已固定卡片' : '待办事项'} · {visible.length} 项</span>
          {urgentCount > 0 && <span className="widget-urgent">紧急 {urgentCount}</span>}
        </div>

        {visible.length === 0 ? (
          <div className="widget-empty">
            <span className="empty-mark"><CheckIcon size={18} /></span>
            <b>今天没有待办</b>
            <span>点击“添加事项”开始安排</span>
          </div>
        ) : visible.map((t) => {
          const st = statusOf(t);
          const doneSubs = (t.subtasks || []).filter(s => s.done).length;
          const isOpen = expanded === t.id;
          return (
            <div key={t.id}
              className={`widget-todo ${st} ${dragOver === t.id ? 'dragging' : ''} ${isOpen ? 'expanded' : ''}`}
              draggable
              onDragStart={() => { dragId.current = t.id; didDrag.current = true; }}
              onDragEnd={() => { dragId.current = null; setDragOver(null); setTimeout(() => { didDrag.current = false; }, 50); }}
              onDragOver={e => { e.preventDefault(); setDragOver(t.id); }}
              onDragLeave={() => setDragOver(null)}
              onDrop={e => { e.preventDefault(); reorder(t.id); }}
              onClick={() => { if (!didDrag.current) setExpanded(isOpen ? null : t.id); }}>
              <div className="widget-todo-row">
                <GripIcon size={12} className="grip" />
                <div className="widget-todo-title">{t.title}</div>
                <button className="icon-btn pin" aria-label={t.pinned ? '取消固定' : '固定到小窗'} title={t.pinned ? '取消固定' : '固定到小窗'}
                  onClick={e => { e.stopPropagation(); togglePin(t); }}>
                  <PinIcon size={13} style={t.pinned ? { fill: 'currentColor' } : undefined} />
                </button>
                <button className="icon-btn quick-action" aria-label="完成" title="完成"
                  onClick={e => { e.stopPropagation(); toggleDone(t); }}><CircleCheckIcon size={12} /></button>
                <button className="icon-btn quick-action danger" aria-label="删除" title="删除"
                  onClick={e => { e.stopPropagation(); remove(t); }}><TrashIcon size={12} /></button>
                <ChevronDown size={12} className={`widget-expand-arrow ${isOpen ? 'open' : ''}`} />
              </div>
              <div className="widget-todo-tags">
                <span className="widget-chip">#{t.category}</span>
                <span className={`widget-due ${st}`}>{formatDueLabel(t.dueDate)} · {t.dueDate.slice(5)}</span>
                {t.priority === 'high' && <span className="widget-priority"><FlagIcon size={10} />高</span>}
                {t.recurrence && t.recurrence !== 'none' && <span className="widget-recur" title="重复事项"><RepeatIcon size={10} /></span>}
              </div>
              {(t.note || (t.subtasks && t.subtasks.length > 0)) && (
                <div className="widget-todo-extra">
                  {t.note && <div className={`widget-todo-note ${isOpen ? 'full' : ''}`}><NoteIcon size={11} />{t.note}</div>}
                  {t.subtasks && t.subtasks.length > 0 && (
                    <>
                      <div className="widget-progress"><span style={{ width: `${doneSubs / t.subtasks.length * 100}%` }} /></div>
                      <div className="widget-progress-text">子任务 {doneSubs}/{t.subtasks.length}</div>
                      {isOpen && (
                        <div className="widget-subtasks">
                          {t.subtasks.map(s => (
                            <label key={s.id} onClick={e => e.stopPropagation()}>
                              <input type="checkbox" checked={s.done} onChange={() => toggleSubtask(t, s.id)} />{s.title}
                            </label>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {showUndo && (
          <div className="widget-notice undo"><UndoIcon size={12} />已删除<button onClick={undo}>撤销</button></div>
        )}

        <div className="widget-actions">
          <button className="btn-primary" aria-label="添加事项" onClick={() => api().openPanel('quick-add')}><PlusIcon size={13} />{t('addShort')}</button>
        </div>
      </div>

      <div className={`scan-dock ${scanDockOpen || scanResults ? 'open' : ''} ${scanning || scanNotice || scanResults ? 'has-content' : ''} ${scanning ? 'busy' : ''}`}
        onMouseEnter={() => setScanDockOpen(true)}
        onMouseLeave={() => { if (!scanResults) setScanDockOpen(false); }}>
        <button className="scan-dock-trigger" aria-label={t('smartScan')} title={t('smartScan')} disabled={scanning} onClick={runScan}>
          {scanning ? <span className="scan-spinner" /> : <ScanIcon size={15} />}
          <span className="scan-dock-label">{scanning ? t('scanning') : t('smartScan')}</span>
          {scanResults && <span className="scan-dock-count">{scanResults.filter(r => r.selected).length}</span>}
        </button>
        <div className="scan-dock-body">
          {scanning && <div className="scan-dock-status"><span className="scan-spinner" />{scanNotice}</div>}
          {!scanning && scanNotice && <div className="scan-dock-status">{scanNotice}</div>}
          {scanResults && (
            <>
              <div className="widget-scan-title">扫描结果 · 勾选后保存</div>
              {scanResults.map((item, i) => (
                <label key={i} className="scan-item">
                  <input type="checkbox" checked={item.selected}
                    onChange={e => setScanResults(rs => rs ? rs.map((r, j) => j === i ? { ...r, selected: e.target.checked } : r) : rs)} />
                  <span className="scan-item-body">
                    <span className="scan-item-title">{item.title || '未命名事项'}</span>
                    <span className="scan-item-meta">{item.dueDate || '未识别日期'} · {item.category}</span>
                  </span>
                </label>
              ))}
              <div className="widget-scan-actions">
                <button className="btn-ghost" onClick={() => { setScanResults(null); setScanNotice(''); setScanDockOpen(false); }}>取消</button>
                <button className="btn-primary" onClick={saveScan}><CheckIcon size={12} />保存勾选</button>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="widget-footer">
        {widgetMode === 'pet' && <span><GripIcon size={12} />拖动移动</span>}
        <span className="widget-credit" role="button" aria-label="查看 GitHub 仓库"
          title="GitHub · Wmc576/DoList" onClick={() => api().openExternal('https://github.com/Wmc576/DoList')}>
          <GithubIcon size={12} /><span>leo</span>
        </span>
        <span className="gear" role="button" aria-label="设置" onClick={() => api().openPanel('settings')}><SettingsIcon size={13} /></span>
      </div>
      </div>
    </div>
  );
}
