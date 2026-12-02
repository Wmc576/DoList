import { app, BrowserWindow, Tray, Menu, ipcMain, globalShortcut, nativeImage, shell, dialog, screen } from 'electron';
import { autoUpdater } from 'electron-updater';
import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { getCalendar, getSettings, getTodos, saveCalendar, saveSettings, saveTodos, getSchedule, saveSchedule, exportAll, importAll, runMigrations, getNotifications, saveNotifications, addNotification, markNotificationHandled } from './store';
import { logEvent, getLogPath, telemetry } from './logger';
import { IPC } from '../shared/ipc';
import { registerSystemReminders, unregisterSystemReminders, runBackgroundReminder, consumeBackgroundNotifications } from './system-reminder';
import { buildIcs, mergeBackup, replaceBackup } from './backup-service';
import { captureDisplay } from './capture-service';
import { playReminderSound, systemNotify } from './reminder-service';
import { currentWeekInfo } from './calendar-service';
import { extractTodos as aiExtractTodos, parseCalendar as aiParseCalendar } from './ai-service';
import { extractPdfText } from './pdf-service';
import { recognizeImage } from './ocr-service';
import { extractTodosLocally } from './local-extract';
import { parseCalendarLocally } from './local-calendar';
import { parseScheduleText } from '../shared/schedule';
import * as XLSX from 'xlsx';
import { daysLeft, type ScheduleType, type Todo } from '../shared/types';
import { nextDueDate as nextRecurrenceDate } from '../shared/recurrence';

let widgetWindow: BrowserWindow | null = null;
let panelWindow: BrowserWindow | null = null;
let shotWindow: BrowserWindow | null = null;
let reminderWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let reminderTimer: NodeJS.Timeout | null = null;
let repeatTimer: NodeJS.Timeout | null = null;
let lastDailyDate = '';
let lastWeeklyKey = '';
let shotResolve: ((dataUrl: string | null) => void) | null = null;
let shotOpenPanel = true;
let shotRealtime = false;
let shotDisplay: Electron.Display | null = null;
let shotImage: any = null;
let shotScale = 1;
let pendingReminder: { title: string; body: string } | null = null;
let lastDeleted: Todo | null = null;
let reducedMotion = false;
const PET_SIZE = 68;
let widgetExpanded = false;
let widgetContentHeight = 420;
let widgetAnchor = { x: 0, y: 0 };
let widgetHoverTimer: NodeJS.Timeout | null = null;
let widgetTweenTimer: NodeJS.Timeout | null = null;
let widgetTweening = false;
let lastWidgetBoundsKey = '';
let widgetOutsideSince = 0;

const DEV_URL = 'http://localhost:5173';
const isDev = !app.isPackaged;

function rendererUrl(hash = '') {
  if (isDev) return `${DEV_URL}/#${hash}`;
  return `file://${path.join(__dirname, '../renderer/index.html')}#${hash}`;
}

function createWidget() {
  const s = getSettings();
  const card = (s.widgetMode || 'pet') === 'card';
  widgetContentHeight = 420;
  widgetExpanded = card;
  const pos = clampWidgetPosition(s.widgetPosition?.x ?? -1, s.widgetPosition?.y ?? -1, PET_SIZE, PET_SIZE);
  widgetAnchor = { x: pos.x, y: pos.y };
  const w = card ? widgetWidth() : PET_SIZE;
  const h = card ? widgetContentHeight : PET_SIZE;
  const bounds = clampWidgetPosition(pos.x + PET_SIZE - w, pos.y + PET_SIZE - h, w, h);
  widgetWindow = new BrowserWindow({
    width: w, height: h, frame: false, resizable: false, transparent: true,
    alwaysOnTop: true, skipTaskbar: true, x: bounds.x, y: bounds.y,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  widgetWindow.loadURL(rendererUrl('widget'));
  widgetWindow.on('closed', () => { widgetWindow = null; });
}

function createPanel() {
  if (panelWindow && !panelWindow.isDestroyed()) { panelWindow.focus(); return; }
  const b = getSettings().panelBounds;
  panelWindow = new BrowserWindow({
    width: b?.width ?? 920, height: b?.height ?? 660, minWidth: 760, minHeight: 520,
    x: b?.x, y: b?.y, frame: false, titleBarStyle: 'hidden',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  panelWindow.loadURL(rendererUrl('panel'));
  const saveBounds = () => {
    if (!panelWindow || panelWindow.isDestroyed() || panelWindow.isMinimized()) return;
    const r = panelWindow.getBounds();
    saveSettings({ ...getSettings(), panelBounds: { x: r.x, y: r.y, width: r.width, height: r.height } });
  };
  panelWindow.on('close', saveBounds);
  panelWindow.on('closed', () => { panelWindow = null; });
}

function openSettings() {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.webContents.send(IPC.navigate, 'settings'); panelWindow.focus();
  } else {
    createPanel();
    panelWindow?.webContents.once('did-finish-load', () => panelWindow?.webContents.send(IPC.navigate, 'settings'));
  }
}

function createTray() {
  const iconPath = path.join(__dirname, '../../assets/tray.png');
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('校园待办提醒');
  tray.on('click', () => createPanel());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开管理面板', click: () => createPanel() },
    { label: '截图识别', click: () => { startScreenshot(); } },
    { label: '显示/隐藏小窗', click: () => {
      if (!widgetWindow) createWidget();
      else if (widgetWindow.isVisible()) widgetWindow.hide();
      else widgetWindow.show();
    } },
    { label: '设置', click: () => openSettings() },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  ]));
}

function registerShortcut() {
  globalShortcut.unregisterAll();
  globalShortcut.register('Control+Shift+Space', () => {
    if (!panelWindow || panelWindow.isDestroyed()) createPanel();
    else { panelWindow.focus(); panelWindow.webContents.send(IPC.navigate, 'quick-add'); }
    setTimeout(() => {
      const target = panelWindow && !panelWindow.isDestroyed() ? panelWindow : widgetWindow;
      target?.webContents.send(IPC.focusQuickAdd);
    }, 300);
  });
  globalShortcut.register(getSettings().screenshotHotkey || 'Alt+A', () => { startScreenshot(); });
}

// ============ 截图（多显示器 / 实时模式） ============
async function startScreenshot(openPanelOnCommit = true): Promise<string | null> {
  if (shotWindow && !shotWindow.isDestroyed()) return null;
  shotOpenPanel = openPanelOnCommit;
  shotRealtime = !!getSettings().realtimeCapture;
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  shotDisplay = display;
  shotScale = display.scaleFactor;

  return new Promise<string | null>((resolve) => {
    shotResolve = resolve;
    (async () => {
      try {
        shotImage = shotRealtime ? null : await captureDisplay(display);
        if (!shotRealtime && (!shotImage || shotImage.isEmpty())) throw new Error('无法获取屏幕画面');
        const preview = shotImage ? shotImage.toDataURL() : '';
        shotWindow = new BrowserWindow({
          x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
          frame: false, fullscreen: true, alwaysOnTop: true, skipTaskbar: true, show: false,
          webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
        });
        shotWindow.loadURL(rendererUrl('screenshot'));
        shotWindow.once('ready-to-show', () => {
          shotWindow?.show();
          shotWindow?.webContents.send(IPC.shotImage, preview);
          shotWindow?.webContents.send(IPC.shotRealtime, shotRealtime);
        });
        shotWindow.on('closed', () => {
          shotWindow = null; shotImage = null;
          if (shotResolve) { const r = shotResolve; shotResolve = null; r(null); }
        });
      } catch {
        if (shotResolve) { const r = shotResolve; shotResolve = null; r(null); }
        if (shotWindow && !shotWindow.isDestroyed()) shotWindow.close();
      }
    })();
  });
}

async function commitShot(rect: { x: number; y: number; width: number; height: number }) {
  const win = shotWindow;
  if (!win || win.isDestroyed()) return;
  let image = shotImage;
  if (shotRealtime) {
    win.hide();
    await new Promise(r => setTimeout(r, 220));
    image = await captureDisplay(shotDisplay || screen.getDisplayNearestPoint(screen.getCursorScreenPoint()));
  }
  if (!image || image.isEmpty()) { win.close(); return; }
  const dataUrl = image.crop({
    x: Math.round(rect.x * shotScale), y: Math.round(rect.y * shotScale),
    width: Math.round(rect.width * shotScale), height: Math.round(rect.height * shotScale),
  }).toDataURL();
  if (shotResolve) { const r = shotResolve; shotResolve = null; r(dataUrl); }
  if (shotOpenPanel) {
    if (!panelWindow || panelWindow.isDestroyed()) createPanel();
    const deliver = () => {
      panelWindow?.webContents.send(IPC.navigate, 'smart-input');
      panelWindow?.webContents.send(IPC.shotResult, dataUrl);
    };
    if (panelWindow && !panelWindow.isDestroyed() && !panelWindow.webContents.isLoading()) deliver();
    else panelWindow?.webContents.once('did-finish-load', deliver);
  }
  win.close();
}

function cancelShot() { if (shotWindow && !shotWindow.isDestroyed()) shotWindow.close(); }

// ============ 提醒与声音 ============
function showReminderPopup(title: string, body: string) {
  pendingReminder = { title, body };
  if (reminderWindow && !reminderWindow.isDestroyed()) {
    reminderWindow.webContents.send(IPC.reminderData, pendingReminder);
    reminderWindow.show(); reminderWindow.focus(); return;
  }
  reminderWindow = new BrowserWindow({
    width: 380, height: 220, frame: false, resizable: false, alwaysOnTop: true,
    skipTaskbar: true, transparent: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  reminderWindow.loadURL(rendererUrl('reminder'));
  reminderWindow.webContents.once('did-finish-load', () => reminderWindow?.webContents.send(IPC.reminderData, pendingReminder));
  reminderWindow.on('closed', () => { reminderWindow = null; });
}

function stopRepeat() { if (repeatTimer) { clearInterval(repeatTimer); repeatTimer = null; } pendingReminder = null; }
function startRepeat() {
  if (repeatTimer) clearInterval(repeatTimer);
  const minutes = Math.max(1, getSettings().repeatIntervalMinutes || 10);
  repeatTimer = setInterval(() => {
    if (!pendingReminder) { stopRepeat(); return; }
    if (getSettings().popupReminderEnabled) showReminderPopup(pendingReminder.title, pendingReminder.body);
    else systemNotify(pendingReminder.title, pendingReminder.body);
  }, minutes * 60 * 1000);
}

function fireReminder(title: string, body: string) {
  addNotification({ id: `${Date.now()}-${Math.random()}`, title, body, at: Date.now(), handled: false });
  telemetry('reminder_fired', { title });
  const settings = getSettings();
  if (settings.popupReminderEnabled) { showReminderPopup(title, body); playReminderSound(); }
  else systemNotify(title, body);
  if (settings.repeatReminderEnabled) startRepeat();
}

function checkReminders() {
  const settings = getSettings();
  const now = new Date();
  const timeKey = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todos = getTodos().filter(t => !t.done);

  if (settings.dailyReminderEnabled && timeKey >= settings.dailyReminderTime && lastDailyDate !== dateKey) {
    const todayTodos = todos.filter(t => t.dueDate === dateKey || (t.dueDate && daysLeft(t.dueDate, now) <= 1));
    fireReminder('今日待办', todayTodos.length ? todayTodos.map(t => `· ${t.title}`).join('\n') : '今天没有待办，轻松一下！');
    lastDailyDate = dateKey;
  }

  if (settings.weeklyReminderEnabled && now.getDay() === 1 && timeKey >= settings.dailyReminderTime) {
    const weekKey = `W${dateKey}`;
    if (lastWeeklyKey !== weekKey) {
      const info = currentWeekInfo(getCalendar(), now);
      const weekTodos = todos.filter(t => t.dueDate >= info.week.startDate && t.dueDate <= info.week.endDate);
      fireReminder(`本周工作安排 · 第${info.week.week}周`, weekTodos.length ? weekTodos.map(t => `· ${t.title}`).join('\n') : '本周暂无待办');
      lastWeeklyKey = weekKey;
    }
  }

  if (settings.criticalReminderEnabled && timeKey >= '08:00') {
    const critical = todos.filter(t => t.dueDate && daysLeft(t.dueDate, now) <= 1 && t.lastNotified !== dateKey);
    if (critical.length) {
      fireReminder('临界提醒', critical.map(t => `· ${t.title}（${t.dueDate === dateKey ? '今天截止' : '明天截止'}）`).join('\n'));
      const list = getTodos();
      list.forEach(t => { if (critical.some(c => c.id === t.id)) t.lastNotified = dateKey; });
      saveTodos(list);
    }
  }
}

// ============ 小窗位置/尺寸：自由拖动、边界约束、展开收拢 ============
function widgetWidth(): number {
  return getSettings().widgetSize === 'wide' ? 340 : 272;
}

function clampWidgetPosition(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const fallback = screen.getPrimaryDisplay();
  const display = x >= 0 && y >= 0
    ? screen.getDisplayMatching({ x, y, width: w, height: h }) || fallback
    : fallback;
  const area = display.workArea;
  const margin = 8;
  return {
    x: Math.round(Math.min(Math.max(x, area.x + margin), Math.max(area.x + margin, area.x + area.width - w - margin))),
    y: Math.round(Math.min(Math.max(y, area.y + margin), Math.max(area.y + margin, area.y + area.height - h - margin))),
  };
}

function placeWidget(x: number, y: number, w: number, h: number) {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  const pos = clampWidgetPosition(x, y, w, h);
  widgetWindow.setBounds({ x: pos.x, y: pos.y, width: w, height: h });
}

function persistWidgetPosition() {
  const pos = clampWidgetPosition(widgetAnchor.x, widgetAnchor.y, PET_SIZE, PET_SIZE);
  widgetAnchor = pos;
  saveSettings({ ...getSettings(), widgetPosition: { x: pos.x, y: pos.y } });
}

function widgetMode(): 'pet' | 'card' {
  return (getSettings().widgetMode || 'pet') === 'card' ? 'card' : 'pet';
}

function targetWidgetRect(expanded: boolean): { x: number; y: number; width: number; height: number } {
  if (!expanded) return { x: widgetAnchor.x, y: widgetAnchor.y, width: PET_SIZE, height: PET_SIZE };
  const w = widgetWidth();
  const h = Math.max(120, Math.min(720, Math.round(widgetContentHeight)));
  return { x: widgetAnchor.x + PET_SIZE - w, y: widgetAnchor.y + PET_SIZE - h, width: w, height: h };
}

function animateWidgetTo(target: ReturnType<typeof targetWidgetRect>, duration = 200) {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (widgetTweenTimer) { clearInterval(widgetTweenTimer); widgetTweenTimer = null; }
  const from = widgetWindow.getBounds();
  const clamped = clampWidgetPosition(target.x, target.y, target.width, target.height);
  const goal = { ...clamped, width: target.width, height: target.height };
  const apply = (r: { x: number; y: number; width: number; height: number }) => placeWidget(r.x, r.y, r.width, r.height);
  if (reducedMotion || duration <= 0) {
    apply(goal); widgetTweening = false; lastWidgetBoundsKey = ''; return;
  }
  widgetTweening = true;
  lastWidgetBoundsKey = '';
  const start = Date.now();
  widgetTweenTimer = setInterval(() => {
    if (!widgetWindow || widgetWindow.isDestroyed()) {
      if (widgetTweenTimer) clearInterval(widgetTweenTimer);
      widgetTweenTimer = null; widgetTweening = false; return;
    }
    const t = Math.min(1, (Date.now() - start) / duration);
    const e = 1 - Math.pow(1 - t, 3);
    apply({
      x: Math.round(from.x + (goal.x - from.x) * e),
      y: Math.round(from.y + (goal.y - from.y) * e),
      width: Math.round(from.width + (goal.width - from.width) * e),
      height: Math.round(from.height + (goal.height - from.height) * e),
    });
    if (t >= 1) {
      if (widgetTweenTimer) clearInterval(widgetTweenTimer);
      widgetTweenTimer = null; widgetTweening = false; lastWidgetBoundsKey = '';
    }
  }, 16);
}

function setWidgetExpanded(expanded: boolean) {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (widgetMode() === 'card' && !expanded) return;
  if (widgetExpanded === expanded) {
    widgetWindow.webContents.send(IPC.widgetExpandedChanged, expanded);
    return;
  }
  widgetExpanded = expanded;
  animateWidgetTo(targetWidgetRect(expanded), 200);
  if (!expanded) persistWidgetPosition();
  widgetWindow.webContents.send(IPC.widgetExpandedChanged, expanded);
}

function monitorWidgetHover() {
  if (!widgetWindow || widgetWindow.isDestroyed() || widgetMode() === 'card' || widgetTweening) return;
  const b = widgetWindow.getBounds();
  const key = `${b.x},${b.y},${b.width},${b.height}`;
  if (key !== lastWidgetBoundsKey) {
    lastWidgetBoundsKey = key;
    return;
  }
  const p = screen.getCursorScreenPoint();
  const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
  if (inside) {
    widgetOutsideSince = 0;
    if (!widgetExpanded) setWidgetExpanded(true);
    return;
  }
  if (!widgetExpanded) return;
  if (!widgetOutsideSince) widgetOutsideSince = Date.now();
  if (Date.now() - widgetOutsideSince > 220) setWidgetExpanded(false);
}

function animateWidgetHeight(target: number) {
  if (!widgetExpanded || !widgetWindow || widgetWindow.isDestroyed()) return;
  const h = Math.max(120, Math.min(720, Math.round(target)));
  if (Math.abs(h - widgetContentHeight) <= 4) return;
  widgetContentHeight = h;
  animateWidgetTo(targetWidgetRect(true), 140);
}

function applyWidgetMode() {
  const mode = widgetMode();
  if (mode === 'card') setWidgetExpanded(true);
  else setWidgetExpanded(false);
  widgetWindow?.webContents.send(IPC.settingsChanged, getSettings());
}

async function readScheduleSource(filePath: string): Promise<{ text: string; hint?: ScheduleType }> {
  const ext = path.extname(filePath).toLowerCase();
  const name = path.basename(filePath);
  const hint: ScheduleType | undefined = /排班|值班|shift|roster/i.test(name)
    ? 'shift'
    : /课表|课程|class|course|timetable/i.test(name) ? 'course' : undefined;

  if (ext === '.xlsx' || ext === '.xls') {
    const book = XLSX.readFile(filePath, { type: 'file' });
    const text = book.SheetNames.map(sheet => XLSX.utils.sheet_to_csv(book.Sheets[sheet], { blankrows: false })).join('\n');
    return { text, hint };
  }
  if (ext === '.pdf') return { text: await extractPdfText(filePath), hint };
  if (['.png', '.jpg', '.jpeg', '.bmp', '.webp'].includes(ext)) {
    const mime = ext === '.jpg' ? 'jpeg' : ext.slice(1);
    const dataUrl = `data:image/${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
    return { text: await recognizeImage(dataUrl), hint };
  }
  return { text: fs.readFileSync(filePath, 'utf-8'), hint };
}

function setupIPC() {
  ipcMain.handle(IPC.getTodos, () => getTodos());
  ipcMain.handle(IPC.addTodo, (_e, todo) => { const list = getTodos(); list.unshift(todo); saveTodos(list); return list; });
  ipcMain.handle(IPC.updateTodo, (_e, todo) => {
    const list = getTodos(); const i = list.findIndex(t => t.id === todo.id);
    if (i >= 0) {
      const old = list[i];
      if (todo.done && !old.done && old.recurrence && old.recurrence !== 'none' && old.dueDate) {
        list[i] = { ...old, done: true };
        list.unshift({ ...old, id: `${Date.now()}-${Math.random()}`, dueDate: nextRecurrenceDate(old.dueDate, old.recurrence!, old.skipDates || []), done: false, createdAt: Date.now(), lastNotified: undefined });
      } else list[i] = todo;
    }
    saveTodos(list); return list;
  });
  ipcMain.handle(IPC.completeTodo, (_e, id: string, mode: 'once' | 'series' | 'skip' | 'end') => {
    const list = getTodos();
    const idx = list.findIndex(t => t.id === id);
    if (idx < 0) return list;
    const t = list[idx];
    if (mode === 'skip') {
      const next = nextRecurrenceDate(t.dueDate, t.recurrence || 'weekly', [...(t.skipDates || []), t.dueDate]);
      list[idx] = { ...t, dueDate: next, skipDates: [...(t.skipDates || []), t.dueDate], lastNotified: undefined };
    } else if (mode === 'series' && t.recurrence && t.recurrence !== 'none' && t.dueDate) {
      list[idx] = { ...t, done: true };
      list.unshift({ ...t, id: `${Date.now()}-${Math.random()}`, dueDate: nextRecurrenceDate(t.dueDate, t.recurrence, t.skipDates || []), done: false, createdAt: Date.now(), lastNotified: undefined });
    } else if (mode === 'end') {
      list[idx] = { ...t, done: true, recurrence: 'none', recurrenceEnd: undefined };
    } else {
      list[idx] = { ...t, done: true };
    }
    saveTodos(list); return list;
  });
  ipcMain.handle(IPC.deleteTodo, (_e, id) => {
    const list = getTodos();
    lastDeleted = list.find(t => t.id === id) || null;
    const next = list.filter(t => t.id !== id); saveTodos(next); return next;
  });
  ipcMain.handle(IPC.undoDelete, () => {
    if (!lastDeleted) return getTodos();
    const list = getTodos(); list.unshift(lastDeleted); lastDeleted = null; saveTodos(list); return list;
  });
  ipcMain.handle(IPC.reorderTodos, (_e, ids: string[]) => {
    const list = getTodos(); const map = new Map(list.map(t => [t.id, t]));
    const ordered = ids.map(id => map.get(id)).filter(Boolean) as typeof list;
    list.forEach(t => { if (!ids.includes(t.id)) ordered.push(t); });
    ordered.forEach((t, i) => { t.order = i; }); saveTodos(ordered); return ordered;
  });

  ipcMain.handle(IPC.getSettings, () => getSettings());
  ipcMain.handle(IPC.setSettings, (_e, settings) => {
    const oldMode = widgetMode();
    const oldSize = getSettings().widgetSize;
    saveSettings(settings);
    app.setLoginItemSettings({ openAtLogin: !!settings.autoLaunch });
    registerShortcut();
    if (!settings.repeatReminderEnabled) stopRepeat();
    if (oldMode !== widgetMode()) {
      applyWidgetMode();
    } else if (widgetExpanded && oldSize !== settings.widgetSize) {
      animateWidgetTo(targetWidgetRect(true), 180);
    }
    widgetWindow?.webContents.send(IPC.settingsChanged, settings);
    panelWindow?.webContents.send(IPC.settingsChanged, settings);
    return settings;
  });

  ipcMain.handle(IPC.getCalendar, () => getCalendar());
  ipcMain.handle(IPC.getWeekInfo, () => currentWeekInfo(getCalendar()));
  ipcMain.handle(IPC.setCalendar, (_e, cal) => { saveCalendar(cal); return cal; });
  ipcMain.handle(IPC.updateCalendarWeek, (_e, week) => {
    const cal = getCalendar();
    const idx = cal.weeks.findIndex(w => w.week === week.week);
    if (idx >= 0) cal.weeks[idx] = { ...cal.weeks[idx], ...week };
    cal.manualEdited = true;
    saveCalendar(cal);
    return cal;
  });
  ipcMain.handle(IPC.getNotifications, () => getNotifications());
  ipcMain.handle(IPC.clearNotifications, () => { saveNotifications([]); return true; });
  ipcMain.handle(IPC.markNotificationHandled, (_e, id) => markNotificationHandled(id));
  ipcMain.handle(IPC.exportLogs, async () => {
    const r = await dialog.showSaveDialog({ defaultPath: '校园待办提醒-日志.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.copyFileSync(getLogPath(), r.filePath); return true;
  });
  ipcMain.handle(IPC.exportIcs, async () => {
    const r = await dialog.showSaveDialog({ defaultPath: `校园待办-${new Date().toISOString().slice(0, 10)}.ics`, filters: [{ name: 'iCalendar', extensions: ['ics'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, buildIcs(), 'utf-8'); return true;
  });
  ipcMain.handle(IPC.checkForUpdates, async () => {
    try {
      const url = getSettings().updateUrl || process.env.UPDATE_URL;
      if (url) autoUpdater.setFeedURL({ provider: 'generic', url });
      // 未设置 updateUrl 时使用 package.json 中的 GitHub publish 配置
      const result = await autoUpdater.checkForUpdates();
      return result?.updateInfo?.version ? `发现新版本 ${result.updateInfo.version}，将自动下载` : '已是最新版本';
    } catch (e: any) { return `检查更新失败：${e.message || '未知错误'}`; }
  });

  ipcMain.handle(IPC.registerSystemReminder, () => registerSystemReminders());
  ipcMain.handle(IPC.unregisterSystemReminder, async () => { await unregisterSystemReminders(); return true; });
  ipcMain.handle(IPC.uninstallApp, async () => {
    const answer = await dialog.showMessageBox({
      type: 'warning', buttons: ['卸载软件', '取消'], defaultId: 1,
      title: '卸载校园待办提醒',
      message: '确定要卸载校园待办提醒吗？',
      detail: '将清理软件本体、待办数据、缓存、日志、开机自启和计划任务。此操作不可撤销。',
    });
    if (answer.response !== 0) return false;
    await unregisterSystemReminders();
    app.setLoginItemSettings({ openAtLogin: false });

    if (!app.isPackaged) {
      dialog.showMessageBox({ type: 'info', message: '开发模式下不会卸载软件本体，仅清理提醒任务。' });
      return true;
    }

    const installDir = path.dirname(process.execPath);
    const uninstaller = fs.readdirSync(installDir).find(f => /^Uninstall .*\.exe$/i.test(f));
    if (uninstaller) {
      try {
        const child = spawn(path.join(installDir, uninstaller), ['/S'], { detached: true, windowsHide: true, stdio: 'ignore' });
        child.unref();
      } catch (e: any) { logEvent('ERROR', 'uninstaller launch failed', e.message); }
    }

    const dataDir = app.getPath('userData');
    const localDir = path.join(process.env.LOCALAPPDATA || '', app.getName());
    setTimeout(() => {
      try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
      try { if (localDir && fs.existsSync(localDir)) fs.rmSync(localDir, { recursive: true, force: true }); } catch { /* ignore */ }
      app.quit();
    }, 1800);
    return true;
  });

  ipcMain.handle(IPC.ocrImage, async (_e, imageBase64) => recognizeImage(imageBase64));
  ipcMain.handle(IPC.extractTodos, async (_e, text, imageBase64) => {
    const settings = getSettings();
    let source = text;
    if (imageBase64 && !source.trim()) source = await recognizeImage(imageBase64);
    if (settings.aiApiKey && settings.aiConsent) {
      try { return await aiExtractTodos(settings, source, imageBase64); }
      catch { /* 降级到本地识别 */ }
    }
    return extractTodosLocally(source, settings.extractRulesJson);
  });
  ipcMain.handle(IPC.importCalendarPdf, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    const text = await extractPdfText(result.filePaths[0]);
    const settings = getSettings();
    if (settings.aiApiKey && settings.aiConsent) {
      try { const cal = await aiParseCalendar(settings, text); return { ...cal, parserVersion: 2, rawText: text.slice(0, 20000), sourcePath: result.filePaths[0] }; }
      catch { /* 降级到本地解析 */ }
    }
    try {
      const cal = parseCalendarLocally(text);
      return { ...cal, parserVersion: 1, rawText: text.slice(0, 20000), sourcePath: result.filePaths[0] };
    } catch (e: any) {
      throw new Error(`校历解析失败：${e.message || '未知错误'}`);
    }
  });

  ipcMain.handle(IPC.getSchedule, () => getSchedule());
  ipcMain.handle(IPC.setSchedule, (_e, schedule) => { saveSchedule(schedule); return schedule; });
  ipcMain.handle(IPC.importScheduleFile, async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: '课表 / 排班表', extensions: ['xlsx', 'xls', 'csv', 'txt', 'pdf', 'png', 'jpg', 'jpeg', 'bmp', 'webp'] },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    try {
      const { text, hint } = await readScheduleSource(result.filePaths[0]);
      const schedule = parseScheduleText(text, hint);
      schedule.sourcePath = result.filePaths[0];
      saveSchedule(schedule);
      return schedule;
    } catch (e: any) {
      throw new Error(`课表/排班表导入失败：${e?.message || '未知错误'}`);
    }
  });

  ipcMain.handle(IPC.exportData, async () => {
    const result = await dialog.showSaveDialog({ defaultPath: `校园待办备份-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (result.canceled || !result.filePath) return false;
    fs.writeFileSync(result.filePath, JSON.stringify(exportAll(), null, 2), 'utf-8'); return true;
  });
  ipcMain.handle(IPC.importData, async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (result.canceled || !result.filePaths[0]) return false;
    const data = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf-8'));
    const choice = await dialog.showMessageBox({
      type: 'question', buttons: ['合并', '覆盖', '取消'], defaultId: 0,
      title: '导入备份', message: '选择导入方式',
      detail: `备份包含 ${Array.isArray(data.todos) ? data.todos.length : 0} 条待办。合并会保留现有数据，覆盖会替换全部数据。`,
    });
    if (choice.response === 2) return false;
    if (choice.response === 0) {
      mergeBackup(data);
    } else replaceBackup(data);
    return true;
  });

  ipcMain.on(IPC.widgetOpacity, (_e, opacity) => {
    saveSettings({ ...getSettings(), opacity });
    widgetWindow?.webContents.send(IPC.widgetOpacity, opacity);
  });
  ipcMain.handle(IPC.getWidgetPosition, () => {
    const b = widgetWindow?.getBounds(); return { x: b?.x ?? 0, y: b?.y ?? 0 };
  });
  ipcMain.on(IPC.setWidgetPosition, (_e, x, y) => widgetWindow?.setPosition(Math.round(x), Math.round(y)));
  ipcMain.on(IPC.saveWidgetPosition, () => persistWidgetPosition());
  ipcMain.on(IPC.resizeWidget, (_e, height) => animateWidgetHeight(height));
  ipcMain.on(IPC.setWidgetExpanded, (_e, expanded) => setWidgetExpanded(!!expanded));
  ipcMain.on(IPC.widgetDragEnd, () => {
    const b = widgetWindow?.getBounds();
    if (!b) return;
    placeWidget(b.x, b.y, b.width, b.height);
    const placed = widgetWindow?.getBounds() || b;
    widgetAnchor = widgetExpanded
      ? { x: placed.x + placed.width - PET_SIZE, y: placed.y + placed.height - PET_SIZE }
      : { x: placed.x, y: placed.y };
    persistWidgetPosition();
  });
  ipcMain.on(IPC.widgetHover, () => { /* 收拢/展开由 setWidgetExpanded 控制，不再贴边隐藏 */ });
  ipcMain.on(IPC.setReducedMotion, (_e, value) => { reducedMotion = !!value; });

  ipcMain.handle(IPC.wechatScreenshot, () => startScreenshot(true));
  ipcMain.handle(IPC.widgetScan, () => startScreenshot(false));
  ipcMain.on(IPC.shotCommit, (_e, rect) => { commitShot(rect); });
  ipcMain.on(IPC.shotCancel, () => cancelShot());

  ipcMain.on(IPC.reminderDismiss, () => { stopRepeat(); reminderWindow?.close(); });
  ipcMain.on(IPC.reminderSnooze, () => { reminderWindow?.close(); if (!repeatTimer) startRepeat(); });

  ipcMain.on(IPC.windowMinimize, () => panelWindow?.minimize());
  ipcMain.on(IPC.windowClose, () => panelWindow?.close());
  ipcMain.on(IPC.openExternal, (_e, url) => shell.openExternal(url));
  ipcMain.on(IPC.openPanel, (_e, view) => {
    if (!panelWindow || panelWindow.isDestroyed()) {
      createPanel();
      if (view) panelWindow?.webContents.once('did-finish-load', () => panelWindow?.webContents.send(IPC.navigate, view));
    } else { if (view) panelWindow.webContents.send(IPC.navigate, view); panelWindow.focus(); }
  });
}

process.on('uncaughtException', (err) => { logEvent('ERROR', 'uncaughtException', err.stack || err.message); });
process.on('unhandledRejection', (reason) => { logEvent('ERROR', 'unhandledRejection', reason); });

const bgArg = process.argv.indexOf('--system-reminder');
const singleInstance = bgArg >= 0 || app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else if (bgArg >= 0) {
  const kind = process.argv[bgArg + 1] || 'daily';
  app.whenReady().then(() => {
    runBackgroundReminder(kind);
    setTimeout(() => app.quit(), 4000);
  });
} else {
app.on('second-instance', () => {
  if (panelWindow && !panelWindow.isDestroyed()) {
    if (panelWindow.isMinimized()) panelWindow.restore();
    panelWindow.focus();
  } else createPanel();
  if (widgetWindow && !widgetWindow.isDestroyed() && !widgetWindow.isVisible()) widgetWindow.show();
});

app.whenReady().then(() => {
  runMigrations();
  consumeBackgroundNotifications();
  logEvent('INFO', 'app start', { version: app.getVersion() });
  telemetry('app_start');
  setupIPC(); createWidget(); createTray(); registerShortcut();
  widgetHoverTimer = setInterval(monitorWidgetHover, 120);
  if (app.isPackaged && getSettings().autoCheckUpdate) {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
  app.setLoginItemSettings({ openAtLogin: !!getSettings().autoLaunch });
  reminderTimer = setInterval(checkReminders, 30000);
  checkReminders();
});
app.on('activate', () => { if (!widgetWindow) createWidget(); });
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (reminderTimer) clearInterval(reminderTimer);
  if (repeatTimer) clearInterval(repeatTimer);
  if (widgetHoverTimer) clearInterval(widgetHoverTimer);
  if (widgetTweenTimer) clearInterval(widgetTweenTimer);
});
}
