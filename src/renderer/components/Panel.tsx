import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { api } from '../api';
import { CATEGORIES, daysLeft, formatDueLabel, type CalendarData, type ExtractedTodo, type ScheduleData, type Settings, type ShiftData, type Todo } from '../../shared/types';
import TodoView from './TodoView';
import CalendarView from './CalendarView';
import ScheduleView from './ScheduleView';
import ShiftView from './ShiftView';
import ConfirmDialog from './ConfirmDialog';
import SettingsView from './SettingsView';
import SmartInputView from './SmartInputView';
import Onboarding from './Onboarding';
import NotificationsView from './NotificationsView';
import { translator } from '../../shared/i18n';
import { BellIcon, CalendarIcon, CheckListIcon, CloseIcon, GithubIcon, LayersIcon, MinusIcon, ScanIcon, SettingsIcon, TrashIcon } from './Icons';

type View = 'todos' | 'calendar' | 'course' | 'shift' | 'schedule' | 'settings' | 'smart-input' | 'quick-add' | 'notifications';

export default function Panel() {
  const [view, setView] = useState<View>('todos');
  const [todos, setTodos] = useState<Todo[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [calendar, setCalendar] = useState<CalendarData | null>(null);
  const [weekInfo, setWeekInfo] = useState<{ inSemester: boolean; week: { week: number } } | null>(null);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleData | null>(null);
  const [shiftSchedule, setShiftSchedule] = useState<ShiftData | null>(null);
  const quickAddRef = useRef<HTMLInputElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const [hoverPill, setHoverPill] = useState({ top: 0, height: 42, visible: false, danger: false });
  // 截图结果统一由面板接收：即使当前不在「智能录入」页，也会带图跳转过去，
  // 避免用户在别的页面按快捷键后截图"凭空消失"。
  const [incomingShot, setIncomingShot] = useState<{ dataUrl: string; seq: number } | null>(null);

  const reload = async () => {
    const [t, s, c, sch, shift, week] = await Promise.all([api().getTodos(), api().getSettings(), api().getCalendar(), api().getSchedule(), api().getShiftSchedule(), api().getWeekInfo()]);
    setTodos(t); setSettings(s); setCalendar(c); setSchedule(sch); setShiftSchedule(shift); setWeekInfo(week);
  };

  const moveHoverPill = (e: ReactMouseEvent<HTMLButtonElement>, danger = false) => {
    const sidebar = sidebarRef.current;
    if (!sidebar) return;
    const item = e.currentTarget.getBoundingClientRect();
    const box = sidebar.getBoundingClientRect();
    setHoverPill({
      top: item.top - box.top,
      height: item.height,
      visible: true,
      danger,
    });
  };

  useEffect(() => {
    if (settings) document.body.className = `panel theme-${settings.backgroundStyle} ${settings.density === 'compact' ? 'density-compact' : ''}`;
    else document.body.className = 'panel';
  }, [settings]);

  // 重看引导时先回到待办页，保证引导的「新建事项」一步有锚点可指
  useEffect(() => {
    if (settings && !settings.onboarded) setView('todos');
  }, [settings]);

  useEffect(() => {
    reload();
    api().onSettingsChanged((s) => setSettings(s));
    api().onNavigate((v) => setView(v as View));
    api().onFocusQuickAdd(() => {
      setView('quick-add');
      setTimeout(() => quickAddRef.current?.focus(), 200);
    });
    api().onShotResult((dataUrl) => {
      if (!dataUrl) return;
      setIncomingShot({ dataUrl, seq: Date.now() });
      setView('smart-input');
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 新手引导打开时不响应页面快捷键（尤其 Esc，否则会把面板一起关掉）
      if (document.querySelector('.guide-layer')) return;
      if ((e.target as HTMLElement)?.matches('input, textarea, select')) return;
      if (e.key === 'n' || e.key === 'N') { setView('quick-add'); setTimeout(() => quickAddRef.current?.focus(), 100); }
      if (e.key === 's' || e.key === 'S') setView('smart-input');
      if (e.key === '1') setView('todos');
      if (e.key === '2') setView('calendar');
      if (e.key === '3') setView('notifications');
      if (e.key === '4') setView('settings');
      if (e.key === '5') setView('course');
      if (e.key === 'Escape') {
        const mask = document.querySelector('.modal-mask') as HTMLElement | null;
        if (mask) mask.click(); else api().windowClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const t = translator(settings?.locale ?? 'zh-CN');
  const nav = (v: View) => setView(v);
  const uninstall = async (keepData: boolean) => { await api().uninstallApp(keepData); };

  return (
    <div className="panel" style={settings?.backgroundStyle === 'custom' && settings.backgroundImage ? {
      backgroundImage: `linear-gradient(rgba(238,242,247,.86), rgba(238,242,247,.86)), url(${settings.backgroundImage})`,
      backgroundSize: 'cover', backgroundPosition: 'center',
    } : undefined}>
      <div className="titlebar">
        <h1><span className="app-mark"><CheckListIcon size={13} /></span>{t('appTitle')}</h1>
        <div className="titlebar-credit" role="button" aria-label="查看 GitHub 仓库" title="GitHub · Wmc576/DoList"
          onClick={() => api().openExternal('https://github.com/Wmc576/DoList')}>
          <GithubIcon size={13} /><span>Leo&Skabq</span>
        </div>
        <div className="titlebar-controls">
          <button onClick={() => api().windowMinimize()} title="最小化"><MinusIcon size={15} /></button>
          <button onClick={() => api().windowClose()} title="关闭"><CloseIcon size={15} /></button>
        </div>
      </div>
      <div className="panel-body">
        <div className="sidebar" ref={sidebarRef} onMouseLeave={() => setHoverPill(p => ({ ...p, visible: false }))}>
          <div className={`nav-hover-pill ${hoverPill.visible ? 'visible' : ''} ${hoverPill.danger ? 'danger' : ''}`}
            style={{ transform: `translateY(${hoverPill.top}px)`, height: hoverPill.height }} />
          <div className="nav-group">
            <div className="nav-label">工作区</div>
            <button data-guide="nav-todos" className={`nav-item ${view === 'todos' || view === 'quick-add' ? 'active' : ''}`} onMouseEnter={e => moveHoverPill(e)} onClick={() => nav('todos')}><CheckListIcon size={14} />{t('todos')}</button>
            <button data-guide="nav-smart" className={`nav-item ${view === 'smart-input' ? 'active' : ''}`} onMouseEnter={e => moveHoverPill(e)} onClick={() => nav('smart-input')}><ScanIcon size={14} />{t('smart')}</button>
            <button data-guide="nav-calendar" className={`nav-item ${view === 'calendar' ? 'active' : ''}`} onMouseEnter={e => moveHoverPill(e)} onClick={() => nav('calendar')}><CalendarIcon size={14} />{t('calendar')}</button>
            <button className={`nav-item ${view === 'course' || view === 'schedule' ? 'active' : ''}`} onMouseEnter={e => moveHoverPill(e)} onClick={() => nav('course')}><CalendarIcon size={14} />课表</button>
            <button className={`nav-item ${view === 'shift' ? 'active' : ''}`} onMouseEnter={e => moveHoverPill(e)} onClick={() => nav('shift')}><LayersIcon size={14} />排班表</button>
          </div>
          <div className="nav-group">
            <div className="nav-label">系统</div>
            <button className={`nav-item ${view === 'notifications' ? 'active' : ''}`} onMouseEnter={e => moveHoverPill(e)} onClick={() => nav('notifications')}><BellIcon size={14} />{t('notifications')}</button>
            <button data-guide="nav-settings" className={`nav-item ${view === 'settings' ? 'active' : ''}`} onMouseEnter={e => moveHoverPill(e)} onClick={() => nav('settings')}><SettingsIcon size={14} />{t('settings')}</button>
            <button className="nav-item danger" onMouseEnter={e => moveHoverPill(e, true)} onClick={() => setConfirmUninstall(true)}><TrashIcon size={14} />卸载软件</button>
          </div>
        </div>
        <div className="content">
          {view === 'todos' && <TodoView todos={todos} onReload={reload} />}
          {view === 'quick-add' && <TodoView todos={todos} onReload={reload} focusRef={quickAddRef} onDone={() => nav('todos')} />}
          {view === 'smart-input' && <SmartInputView onReload={reload} onDone={() => nav('todos')} incomingShot={incomingShot} />}
          {view === 'calendar' && <CalendarView calendar={calendar} todos={todos} onReload={reload} />}
          {(view === 'course' || view === 'schedule') && <ScheduleView schedule={schedule} onReload={reload} inSemester={weekInfo?.inSemester !== false} />}
          {view === 'shift' && <ShiftView schedule={shiftSchedule} onReload={reload} />}
          {view === 'settings' && settings && <SettingsView settings={settings} onReload={reload} onChange={setSettings} />}
          {view === 'notifications' && <NotificationsView />}
        </div>
      </div>
      {confirmUninstall && (
        <ConfirmDialog
          title="卸载校园待办提醒？"
          message="「卸载软件」会连同待办、课表、排班与设置一并删除，且不可恢复，请想清楚再点。若只是暂时不用，请选「保留数据」——它会先在桌面导出一份备份，再保留本地数据，重装后自动接续。"
          danger
          confirmText="卸载并删除全部数据"
          extraText="保留数据卸载"
          cancelText="取消"
          onCancel={() => setConfirmUninstall(false)}
          onExtra={async () => { setConfirmUninstall(false); await uninstall(true); }}
          onConfirm={async () => { setConfirmUninstall(false); await uninstall(false); }}
        />
      )}
      {settings && !settings.onboarded && <Onboarding settings={settings} onClose={() => setSettings({ ...settings, onboarded: true })} />}
    </div>
  );
}
