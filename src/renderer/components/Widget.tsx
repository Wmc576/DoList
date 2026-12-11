import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../api';
import {
  BACKGROUND_STYLES, CAT_SHAPE_PARAMS, WIDGET_THEMES, WIDGET_WEEK_HORIZON, daysLeft, formatDueLabel,
  type BackgroundStyle, type ExtractedTodo, type ScheduleData, type Settings, type ShiftData, type Todo,
} from '../../shared/types';
import {
  CalendarIcon, CheckIcon, ChevronDown, CircleCheckIcon, FlagIcon, GithubIcon, GripIcon,
  LayersIcon, NoteIcon, PaletteIcon, PinIcon, PlusIcon, RepeatIcon, ScanIcon,
  SettingsIcon, TrashIcon, UndoIcon,
} from './Icons';
import { useI18n } from '../hooks/useI18n';
import { useExitingItems } from '../hooks/useExitingItems';

interface WeekInfo {
  week: { week: number; startDate: string; endDate: string; note: string };
  inSemester: boolean;
  message?: string;
}

interface CatApi {
  setOptions(options: Record<string, unknown>): void;
  setLayout(id: string): void;
  getCoat(id: string): Record<string, any>;
  setCustomCoat(coat: Record<string, any>): void;
  setShape(patch: Record<string, number>): void;
  /** 归一化命中区 [x, y, w, h]，范围 0..1 */
  hitRegions(): [number, number, number, number][];
  setInput(keys: Set<string>, buttons: Set<string>): void;
  setPointerNdc(x: number, y: number): void;
  setPointerTarget?(x: number, y: number): void;
  mouseWheel(direction: number): void;
  tap(side: 'Left' | 'Right'): void;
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
  const { isExiting, exitThen } = useExitingItems();
  const [showThemes, setShowThemes] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState('');
  const [scanResults, setScanResults] = useState<(ExtractedTodo & { selected: boolean })[] | null>(null);
  const [scanImage, setScanImage] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [shiftSchedule, setShiftSchedule] = useState<ShiftData | null>(null);
  const [showUndo, setShowUndo] = useState(false);
  /** 是否展开「更远」折叠区（默认不占用小窗空间） */
  const [showLater, setShowLater] = useState(false);
  const [scanDockOpen, setScanDockOpen] = useState(false);
  const [petExpanded, setPetExpanded] = useState(false);
  const [widgetMode, setWidgetMode] = useState<Settings['widgetMode']>('pet');
  const [catFailed, setCatFailed] = useState(false);
  const [catReady, setCatReady] = useState(0);
  const [renderCollapsed, setRenderCollapsed] = useState(true);
  const [isShowCard, setIsShowCard] = useState(false);
  const [isCollapsing, setIsCollapsing] = useState(false);
  const [catOffset, setCatOffset] = useState({ x: 0, y: 0 });
  const dragId = useRef<string | null>(null);
  const petHostRef = useRef<HTMLDivElement>(null);
  const catApiRef = useRef<CatApi | null>(null);
  const petDragRef = useRef<{
    offsetX: number; offsetY: number; winX: number; winY: number; startX: number; startY: number; moved: boolean;
  } | null>(null);
  const localKeysRef = useRef<Set<string>>(new Set());
  const globalKeysRef = useRef<Set<string>>(new Set());
  const mouseButtonsRef = useRef<Set<string>>(new Set());
  const lastCatWakeRef = useRef(0);
  const dragFrameRef = useRef<number | null>(null);
  const pendingDragPosRef = useRef<{ x: number; y: number } | null>(null);
  const widgetPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastExpandRequestRef = useRef(0);
  const lastDragEndRef = useRef(0);
  const commitDragEndRef = useRef(false);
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
    const [t, w, s, p, sch, shift] = await Promise.all([
      api().getTodos(), api().getWeekInfo(), api().getSettings(), api().getWidgetPosition(),
      api().getSchedule().catch(() => null), api().getShiftSchedule().catch(() => null),
    ]);
    setTodos(t); setWeekInfo(w); setSettings(s); setWidgetMode(s.widgetMode || 'pet');
    setSchedule(sch); setShiftSchedule(shift);
    widgetPosRef.current = p;
  };

  const syncCatInput = () => {
    const keys = new Set([...localKeysRef.current, ...globalKeysRef.current]);
    catApiRef.current?.setInput(keys, mouseButtonsRef.current);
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
    const refreshPos = () => { api().getWidgetPosition().then(p => { widgetPosRef.current = p; }).catch(() => {}); };
    window.addEventListener('focus', refreshPos);
    load();
    api().onSettingsChanged((s) => { setSettings(s); setWidgetMode(s.widgetMode || 'pet'); refreshPos(); });
    let collapseTimer = 0;
    api().onWidgetExpanded((state) => {
      setPetExpanded(state.expanded);
      setCatOffset({ x: state.offsetX, y: state.offsetY });
      if (!state.expanded) {
        setScanDockOpen(false); setShowThemes(false);
        // 卡片淡出与窗口缩回期间保持小猫完全隐藏，避免退回瞬间闪一帧
        setIsCollapsing(true);
        window.clearTimeout(collapseTimer);
        collapseTimer = window.setTimeout(() => setIsCollapsing(false), 300);
      } else {
        window.clearTimeout(collapseTimer);
        setIsCollapsing(false);
      }
      refreshPos();
    });
    const timer = setInterval(load, 60000);
    return () => {
      clearInterval(timer);
      window.clearTimeout(collapseTimer);
      window.clearTimeout(idleTimer);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('focus', refreshPos);
    };
  }, []);

  useEffect(() => {
    const style = settings?.backgroundStyle ?? 'frost';
    document.body.className = `widget theme-${style} ${settings?.density === 'compact' ? 'density-compact' : ''} ${settings?.widgetSize === 'wide' ? 'widget-wide' : ''}`;
  }, [settings?.backgroundStyle, settings?.density, settings?.widgetSize]);

  useEffect(() => {
    const useCat = true; // 悬浮球样式已移除，统一使用 7paws 3D 小猫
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
          coat: settings?.catCoat || 'siamese',
          sleepMinutes: settings?.catSleepMinutes ?? 10,
          idleActions: settings?.catIdleActions !== false,
          onError: () => setCatFailed(true),
        });
        if (api) {
          catApiRef.current = api;
          // 通知下方的设置同步 effect：catApi 是异步创建的，避免首次加载时错过配色/体型
          setCatReady(n => n + 1);
        } else setCatFailed(true);
      } catch { setCatFailed(true); }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      catApiRef.current?.destroy();
      catApiRef.current = null;
    };
  }, [widgetMode]);

  const isOpen = widgetMode === 'card' || petExpanded;

  useEffect(() => { setIsShowCard(isOpen); }, [isOpen]);

  // 收拢时先让卡片 CSS 淡出，等主进程 260ms 后把窗口缩回猫尺寸，再切换根节点尺寸
  useEffect(() => {
    if (isOpen) { setRenderCollapsed(false); return; }
    const timer = window.setTimeout(() => setRenderCollapsed(true), 270);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const showCat = widgetMode === 'pet' && !catFailed;
  const petSize = Math.max(64, Math.min(360, settings?.petSize || 132));
  // 主进程按窗口实际尺寸给出反向偏移，确保展开/收拢时猫的屏幕坐标不变
  const catShiftX = isShowCard ? catOffset.x : 0;
  const catShiftY = isShowCard ? catOffset.y : 0;

  useEffect(() => {
    if (!catApiRef.current || !settings) return;
    const cat = catApiRef.current;
    const coatId = settings.catCoat || 'siamese';
    cat.setOptions({
      coat: coatId,
      sleepMinutes: settings.catSleepMinutes ?? 10,
      idleActions: settings.catIdleActions !== false && !isShowCard,
      showKeyboard: settings.catShowKeyboard !== false,
      showMouse: settings.catShowMouse !== false,
      followKeys: !!settings.catFollowKeys,
      leftMouse: !!settings.catLeftHanded,
      paused: isOpen || isCollapsing,
      showKeyLabels: settings.catKeyLabels !== false,
    });
    cat.setLayout(settings.catLayout || '65');
    cat.setShape(CAT_SHAPE_PARAMS[settings.catShape || 'default'] || {});
    const colors: Record<string, string> = {};
    if (settings.catFurColor) { colors.fur = settings.catFurColor; colors.ear = settings.catFurColor; }
    if (settings.catPatchColor) { colors.patch = settings.catPatchColor; colors.stripe = settings.catPatchColor; }
    if (settings.catEyeColor) { colors.eye = settings.catEyeColor; colors.eye2 = settings.catEyeColor; }
    if (Object.keys(colors).length) cat.setCustomCoat({ ...cat.getCoat(coatId), ...colors });
  }, [catReady, isOpen, isShowCard, isCollapsing, settings?.catCoat, settings?.catLayout, settings?.catShape, settings?.catFurColor,
    settings?.catPatchColor, settings?.catEyeColor, settings?.catSleepMinutes, settings?.catIdleActions,
    settings?.catShowKeyboard, settings?.catShowMouse, settings?.catFollowKeys, settings?.catKeyLabels, settings?.catLeftHanded]);

  useEffect(() => {
    if (!showCat || !settings?.catFollowKeys) return;
    const local = localKeysRef.current;
    const global = globalKeysRef.current;
    const down = (e: KeyboardEvent) => { local.add(e.code); syncCatInput(); };
    const up = (e: KeyboardEvent) => { local.delete(e.code); syncCatInput(); };
    // 窗口失焦只清理本窗口按键，全局钩子仍在持续上报
    const clearLocal = () => { local.clear(); syncCatInput(); };
    const offGlobal = api().onGlobalKey?.((evt) => {
      if (evt.type === 'keydown') global.add(evt.code); else global.delete(evt.code);
      syncCatInput();
    });
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearLocal);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearLocal);
      offGlobal?.();
      local.clear(); global.clear(); syncCatInput();
    };
  }, [showCat, settings?.catFollowKeys]);

  useEffect(() => {
    if (!showCat || settings?.catGlobalMouse === false) return;
    const offGlobal = api().onGlobalMouse?.((evt) => {
      const cat = catApiRef.current;
      // 拖动窗口时忽略全局鼠标输入，减少 WebGL/IPC 抢占
      if (!cat || petDragRef.current) return;
      if (evt.type === 'mousemove') {
        // 高频 mousemove 只更新目标；唤醒与转头交给渲染循环阻尼处理
        const now = performance.now();
        if (now - lastCatWakeRef.current > 120) { cat.mouseMoved(); lastCatWakeRef.current = now; }
        if (evt.ndcX !== undefined && evt.ndcY !== undefined) {
          if (cat.setPointerTarget) cat.setPointerTarget(evt.ndcX, evt.ndcY);
          else cat.setPointerNdc(evt.ndcX, evt.ndcY);
        }
      } else if (evt.type === 'mousedown' || evt.type === 'mouseup') {
        const button = evt.button || 'Left';
        if (evt.type === 'mousedown') mouseButtonsRef.current.add(button);
        else mouseButtonsRef.current.delete(button);
        syncCatInput();
        if (evt.type === 'mousedown') cat.mouseMoved();
      } else if (evt.type === 'wheel') {
        cat.mouseWheel(evt.direction || 1);
      }
    });
    return () => {
      offGlobal?.();
      mouseButtonsRef.current.clear();
      syncCatInput();
    };
  }, [showCat, settings?.catGlobalMouse]);

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dateStr = `${now.getMonth() + 1}月${now.getDate()}日 ${['周日','周一','周二','周三','周四','周五','周六'][now.getDay()]}`;
  const weekNum = weekInfo?.week?.week ?? '—';
  const themeLabel = BACKGROUND_STYLES.find(t => t.value === settings?.backgroundStyle)?.label ?? '晨雾蓝';

  // ===== 小窗待办分组 =====
  // 之前的问题：没有今日待办时，会把「一个月后」的事项也当成主要列表铺满小窗，
  // 既不紧急也挤掉真正要做的事。现在按时间远近分层，远期只占一行折叠入口。
  const byOrder = (a: Todo, b: Todo) =>
    (a.order ?? 999) - (b.order ?? 999) || a.dueDate.localeCompare(b.dueDate);
  const activeTodos = todos.filter(t => !t.done && t.dueDate).slice().sort(byOrder);
  const todayTodos = activeTodos.filter(t => t.dueDate === todayStr);
  const overdueTodos = activeTodos.filter(t => daysLeft(t.dueDate) < 0);
  const tomorrowTodos = activeTodos.filter(t => daysLeft(t.dueDate) === 1);
  const weekTodos = activeTodos.filter(t => {
    const d = daysLeft(t.dueDate);
    return d >= 2 && d <= WIDGET_WEEK_HORIZON;
  });
  const laterTodos = activeTodos.filter(t => daysLeft(t.dueDate) > WIDGET_WEEK_HORIZON);
  const farCount = laterTodos.length;
  // 主列表：逾期 → 今天 → 明天 → 本周。远期全部收进折叠区。
  const nearTodos = [...overdueTodos, ...todayTodos, ...tomorrowTodos, ...weekTodos];
  // 置顶只是「排到最前面」，不能像以前那样把非置顶项全部排除掉 ——
  // 那样固定一项就会让其它待办从小窗里消失，属于功能性的数据隐藏。
  const sortPinnedFirst = (list: Todo[]) => [
    ...list.filter((t) => t.pinned),
    ...list.filter((t) => !t.pinned),
  ];
  const visible = sortPinnedFirst(nearTodos);
  const shownLater = showLater ? laterTodos : [];
  const allShown = [...visible, ...shownLater];
  const visibleLabel = overdueTodos.length ? '待处理' : todayTodos.length ? '今日待办' : nearTodos.length ? '接下来' : '待办事项';
  const urgentCount = overdueTodos.length + todayTodos.length;
  const todayWeekday = (now.getDay() + 6) % 7 + 1;
  const todayCourses = (schedule?.entries || []).filter(e => e.day === todayWeekday);
  const todayShifts = (shiftSchedule?.entries || []).filter(e => e.date === todayStr);
  // 今日安排：课程要带「第N节」，否则同一天的课分不清先后
  const periodMeta = (e: { period: number; time?: string }) => (e.time ? `第${e.period}节 ${e.time}` : `第${e.period}节`);
  const todayPlan = [
    ...todayCourses.map(e => ({ id: e.id, text: e.title, meta: periodMeta(e), order: e.period })),
    ...todayShifts.map(e => ({ id: e.id, text: `${e.employee} · ${e.shift}`, meta: e.time || '班次', order: 0 })),
  ].sort((a, b) => (a.order || 99) - (b.order || 99));

  const widgetStyle = {
    '--bg-alpha': settings?.opacity ?? 0.86,
    '--pet-opacity': settings?.opacity ?? 0.86,
    '--overlay': settings?.backgroundStyle === 'night' ? 'rgba(25,26,25,.80)' : 'rgba(255,255,255,.90)',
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
  // 完成后先播退场动画再刷新列表，避免条目「啪」地消失
  const toggleDone = (t: Todo) => {
    exitThen(t.id, async () => { setTodos(await api().updateTodo({ ...t, done: true })); });
  };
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
    const ids = allShown.map(t => t.id);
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
      // 截图结果先在卡片中可见，保存后再收回桌宠
      setScanImage(image);
      api().setWidgetExpanded(true);
      setScanNotice('正在识别文字…');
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
    setScanResults(null); setScanImage(null); setScanNotice('已保存到待办'); await load();
    api().setWidgetExpanded(false);
    setTimeout(() => setScanNotice(''), 1800);
  };

  // 所有坐标写入都集中在 rAF 渲染循环里，mousemove 只更新待提交目标
  const flushDragPosition = () => {
    dragFrameRef.current = null;
    const next = pendingDragPosRef.current;
    if (!next) return;
    pendingDragPosRef.current = null;
    api().setWidgetPosition(next.x, next.y);
    if (commitDragEndRef.current) {
      commitDragEndRef.current = false;
      api().widgetDragEnd();
      api().getWidgetPosition().then(p => { widgetPosRef.current = p; }).catch(() => {});
    }
  };

  const startPetDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // screenX/screenY 是同步的窗口左上角，避免缓存位置过期导致跳变
    const pos = { x: window.screenX, y: window.screenY };
    widgetPosRef.current = pos;
    petDragRef.current = {
      offsetX: e.clientX - pos.x,
      offsetY: e.clientY - pos.y,
      winX: pos.x, winY: pos.y,
      startX: e.clientX, startY: e.clientY,
      moved: false,
    };
    // 按下时不改猫的状态：只有超过阈值进入拖拽才暂停，避免双击前闪一帧
  };

  const movePetDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = petDragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    // 3px 阈值：小于阈值视为点击，不进入拖拽
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (!drag.moved) {
      drag.moved = true;
      // 真正进入拖拽后才暂停 WebGL 与闲置动作
      catApiRef.current?.setOptions({ paused: true, idleActions: false });
    }
    // 拖 dynamic 阶段猫不动：只记录目标，真正写在 rAF/松手时提交
    pendingDragPosRef.current = {
      x: Math.round(e.clientX - drag.offsetX),
      y: Math.round(e.clientY - drag.offsetY),
    };
  };

  const endPetDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const drag = petDragRef.current;
    petDragRef.current = null;
    if (!drag?.moved) {
      // 3px 内视为点击：不移动、不改猫状态，让 dblclick 正常触发
      catApiRef.current?.tap(e.clientX < window.innerWidth / 2 ? 'Left' : 'Right');
      return;
    }
    lastDragEndRef.current = performance.now();
    catApiRef.current?.setOptions({ paused: isShowCard, idleActions: settings?.catIdleActions !== false && !isShowCard });
    commitDragEndRef.current = true;
    // 松手后由 rAF 统一把猫移到最终位置
    if (dragFrameRef.current === null) dragFrameRef.current = requestAnimationFrame(flushDragPosition);
  };

  return (
    <div ref={rootRef}
      className={`widget-root ${isOpen ? 'is-expanded' : 'is-collapsed'} ${isCollapsing ? 'is-collapsing' : ''}`}
      style={{
        ...(renderCollapsed && !isOpen ? { width: petSize, height: petSize } : {}),
        ['--bg-alpha' as string]: settings?.opacity ?? 0.86,
        ['--pet-opacity' as string]: settings?.opacity ?? 0.86,
        ['--cat-shift-x' as string]: `${catShiftX}px`,
        ['--cat-shift-y' as string]: `${catShiftY}px`,
      } as React.CSSProperties}>
      <button className={`pet ${showCat ? 'pet-cat' : ''}`} aria-label="展开待办小窗" title="按住拖动 · 双击展开待办小窗"
        style={{ width: petSize, height: petSize }}
        onPointerDown={startPetDrag}
        onPointerMove={movePetDrag}
        onPointerUp={endPetDrag}
        onPointerCancel={endPetDrag}
        onDoubleClick={(e) => {
          e.preventDefault();
          // 拖拽中/刚拖拽完不弹卡片；双击只切换卡片状态，不改猫坐标
          if (petDragRef.current || dragFrameRef.current !== null) return;
          const now = performance.now();
          if (now - lastDragEndRef.current < 250) return;
          if (now - lastExpandRequestRef.current < 400) return;
          lastExpandRequestRef.current = now;
          api().setWidgetExpanded(!isShowCard);
        }}>
        {showCat ? <div ref={petHostRef} className="pet-cat-host" /> : <CalendarIcon size={16} />}
        <span className="pet-week">{weekNum}</span>
        {urgentCount > 0 && <span className="pet-badge">{urgentCount}</span>}
      </button>
      <div className="widget" style={widgetStyle}>
      <div className="widget-header">
        <div className="widget-top" onMouseUp={() => api().widgetDragEnd()}>
          <div className="widget-week" title="双击打开主界面" onDoubleClick={() => api().openPanel('todos')}><CalendarIcon size={15} />第 {weekNum} 周</div>
          <div className="widget-top-right">
            <span className="widget-date" title="双击打开主界面" onDoubleClick={() => api().openPanel('todos')}>{dateStr}</span>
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
          <span className="widget-sub-title"><LayersIcon size={12} />{visibleLabel} · {visible.length} 项</span>
          <div className="widget-sub-meta">
            {urgentCount > 0 && <span className="widget-urgent">待处理 {urgentCount}</span>}
            {farCount > 0 && <span className="widget-far-hint">{farCount} 项更远</span>}
          </div>
        </div>

        {todayPlan.length > 0 && !scanResults && (
          <div className="widget-plan">
            <div className="widget-plan-title">今日安排</div>
            {todayPlan.slice(0, 4).map(item => (
              <div key={item.id} className="widget-plan-row"><span className="widget-plan-meta">{item.meta}</span><b>{item.text}</b></div>
            ))}
          </div>
        )}

        <div className="widget-list">
        {visible.length === 0 && farCount === 0 ? (
          <div className="widget-empty">
            <span className="empty-mark"><CheckIcon size={18} /></span>
            <b>今天没有待办</b>
            <span>点击“添加事项”开始安排</span>
          </div>
        ) : allShown.map((t, idx) => {
          const st = statusOf(t);
          const doneSubs = (t.subtasks || []).filter(s => s.done).length;
          const isOpen = expanded === t.id;
          return (
            <div key={t.id}
              className={`widget-todo ${st} ${dragOver === t.id ? 'dragging' : ''} ${isOpen ? 'expanded' : ''} ${isExiting(t.id) ? 'leaving' : ''}`}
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
                <span className={`widget-due ${st}`} title={t.dueDate}>
                  <span className="widget-due-text">{formatDueLabel(t.dueDate)}</span>
                  <span className="widget-due-date">{t.dueDate.slice(5).replace('-', '/')}</span>
                </span>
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

        </div>

        {farCount > 0 && (
          <button className={`widget-later-toggle ${showLater ? 'open' : ''}`}
            aria-expanded={showLater}
            onClick={() => setShowLater(v => !v)}>
            <ChevronDown size={12} className={`widget-expand-arrow ${showLater ? 'open' : ''}`} />
            {showLater ? '收起' : `更远 · ${farCount} 项`}
          </button>
        )}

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
        <button type="button" className="widget-credit" aria-label="查看 GitHub 仓库"
          title="GitHub · Wmc576/DoList" onClick={() => api().openExternal('https://github.com/Wmc576/DoList')}>
          <GithubIcon size={12} /><span>Leo&Skabq</span>
        </button>
        <button type="button" className="gear" aria-label="设置" onClick={() => api().openPanel('settings')}><SettingsIcon size={13} /></button>
      </div>
      </div>
    </div>
  );
}
