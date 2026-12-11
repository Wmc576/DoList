// 必须最先执行：接管旧版本的数据目录（见文件内说明）
import './profile-migration';
import { app, BrowserWindow, Tray, Menu, ipcMain, globalShortcut, nativeImage, shell, dialog, screen } from 'electron';
import { autoUpdater } from 'electron-updater';
import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { getCalendar, getSettings, getTodos, saveCalendar, saveSettings, saveTodos, getSchedule, saveSchedule, getShiftSchedule, saveShiftSchedule, exportAll, importAll, runMigrations, getNotifications, saveNotifications, addNotification, markNotificationHandled, store } from './store';
import { logEvent, getLogPath, telemetry } from './logger';
import { IPC } from '../shared/ipc';
import { registerSystemReminders, unregisterSystemReminders, runBackgroundReminder, consumeBackgroundNotifications } from './system-reminder';
import { buildIcs, mergeBackup, replaceBackup } from './backup-service';
import { captureDisplay } from './capture-service';
import { playReminderSound, systemNotify } from './reminder-service';
import { currentWeekInfo } from './calendar-service';
import {
  extractTodos as aiExtractTodos,
  parseCalendar as aiParseCalendar,
  recognizeImageText,
  testConnection as aiTestConnection,
  parseCourseSchedule as aiParseCourseSchedule,
  parseShiftSchedule as aiParseShiftSchedule,
  dedupeScheduleEntries,
} from './ai-service';
import { extractPdfText } from './pdf-service';
import { cleanOcrTemp, recognizeImage } from './ocr-service';
import { parseCalendarLocally } from './local-calendar';
import { startGlobalInput, stopGlobalInput, type GlobalMouseEvent } from './global-input';
import { hardenWindow, installPermissionPolicies, openExternalSafe, secureWebPreferences } from './security';
import { sheetToTsv } from './sheet-rows';
import { parseScheduleText } from '../shared/schedule';
import { looksUnreliableCourse, looksUnreliableShift, parseShiftText } from '../shared/shift-schedule';
import { parseTodosPipeline, fuseTodos } from '../shared/nlp-pipeline';
import * as XLSX from 'xlsx';
import { CATEGORIES, WIDGET_WIDTHS, daysLeft, type Priority, type ScheduleType, type Todo } from '../shared/types';
import { nextDueDate as nextRecurrenceDate } from '../shared/recurrence';

/** 统一收敛新增待办的字段，避免渲染进程传来缺字段/脏值的数据破坏库结构 */
function sanitizeNewTodo(raw: unknown): Todo {
  const t = (raw && typeof raw === 'object' ? raw : {}) as Partial<Todo>;
  const date = typeof t.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate) ? t.dueDate : '';
  const priority: Priority = t.priority === 'high' || t.priority === 'low' ? t.priority : 'normal';
  return {
    id: typeof t.id === 'string' && t.id ? t.id : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: typeof t.title === 'string' ? t.title.trim().slice(0, 500) : '',
    dueDate: date,
    category: CATEGORIES.includes(t.category as never) ? (t.category as Todo['category']) : '其他',
    priority,
    done: !!t.done,
    createdAt: typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? t.createdAt : Date.now(),
    note: typeof t.note === 'string' && t.note ? t.note.slice(0, 4000) : undefined,
    recurrence: t.recurrence,
    recurrenceInterval: t.recurrenceInterval,
    recurrenceWeekday: t.recurrenceWeekday,
    recurrenceEnd: t.recurrenceEnd,
    recurrenceAnchorDay: t.recurrenceAnchorDay,
  };
}

// 重复事项推进：带 recurrenceEnd 截止与锚定日，避免短月跳月
function scheduleNext(t: Todo): string {
  return nextRecurrenceDate(t.dueDate, t.recurrence || 'weekly', t.skipDates || [], {
    interval: t.recurrenceInterval,
    weekday: t.recurrenceWeekday,
    endDate: t.recurrenceEnd,
    anchorDay: t.recurrenceAnchorDay,
  });
}

/** 生成下一个重复实例；超过结束日期时返回 null（不再生成） */
function spawnNextRecurrence(t: Todo): Todo | null {
  const next = scheduleNext(t);
  if (!next) return null;
  return {
    ...t,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    dueDate: next,
    done: false,
    createdAt: Date.now(),
    lastNotified: undefined,
  };
}

let widgetWindow: BrowserWindow | null = null;
let panelWindow: BrowserWindow | null = null;
let shotWindow: BrowserWindow | null = null;
let reminderWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let reminderTimer: NodeJS.Timeout | null = null;
let repeatTimer: NodeJS.Timeout | null = null;
/** 把 "HH:mm" 解析为分钟数，用于数值比较 */
function parseHm(value: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return 8 * 60;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return h * 60 + min;
}

/** 提醒去重状态落盘，避免重启后同一提醒重复弹出 */
const REMINDER_STATE_KEY = 'reminderState';
function readReminderState(): { daily: string; weekly: string } {
  try {
    const raw = store.get(REMINDER_STATE_KEY) as { daily?: string; weekly?: string } | undefined;
    return { daily: raw?.daily || '', weekly: raw?.weekly || '' };
  } catch {
    return { daily: '', weekly: '' };
  }
}
const reminderState = readReminderState();
let activeOcr: AbortController | null = null;
let lastDailyDate = reminderState.daily;
let lastWeeklyKey = reminderState.weekly;

function persistReminderState(): void {
  try {
    store.set(REMINDER_STATE_KEY, { daily: lastDailyDate, weekly: lastWeeklyKey });
  } catch {
    /* 状态写失败不影响提醒本身 */
  }
}
let shotResolve: ((dataUrl: string | null) => void) | null = null;
let shotOpenPanel = true;
let shotPanelWasVisible = false;
let bubbleWindow: BrowserWindow | null = null;
let shotCommitting = false;
let shotRealtime = false;
let shotDisplay: Electron.Display | null = null;
let shotImage: any = null;
let shotScale = 1;
let pendingReminder: { title: string; body: string } | null = null;
let lastDeleted: Todo | null = null;
let reducedMotion = false;
function petSize(): number {
  return Math.max(64, Math.min(360, Math.round(getSettings().petSize || 132)));
}
let widgetExpanded = false;
let widgetContentHeight = 420;
let widgetAnchor = { x: 0, y: 0 };
let widgetHoverTimer: NodeJS.Timeout | null = null;
let widgetTweenTimer: NodeJS.Timeout | null = null;
let widgetTweening = false;
let lastWidgetBoundsKey = '';
let widgetOutsideSince = 0;
let widgetUserDragging = false;
/** 拖动期间缓存窗口尺寸，避免每次 pointermove 都 getBounds/setBounds */
let widgetDragSize = { width: 0, height: 0 };
let widgetHitRegions: { x: number; y: number; width: number; height: number }[] = [];
let widgetIgnoresMouse = false;
let collapseResizeTimer: NodeJS.Timeout | null = null;
let widgetDragWorkArea: Electron.Rectangle | null = null;
let autoMoveSuppressedUntil = 0;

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
  const pos = clampWidgetPosition(s.widgetPosition?.x ?? -1, s.widgetPosition?.y ?? -1, petSize(), petSize());
  widgetAnchor = { x: pos.x, y: pos.y };
  const w = card ? widgetWidth() : petSize();
  const h = card ? widgetContentHeight : petSize();
  const bounds = clampWidgetPosition(pos.x + petSize() - w, pos.y + petSize() - h, w, h);
  widgetWindow = new BrowserWindow({
    width: w, height: h, frame: false, resizable: false, transparent: true,
    alwaysOnTop: true, skipTaskbar: true, x: bounds.x, y: bounds.y,
    webPreferences: secureWebPreferences(path.join(__dirname, 'preload.js')),
  });
  hardenWindow(widgetWindow);
  widgetWindow.loadURL(rendererUrl('widget'));
  widgetWindow.on('closed', () => { widgetWindow = null; });
}

function createPanel() {
  if (panelWindow && !panelWindow.isDestroyed()) { panelWindow.focus(); return; }
  const b = getSettings().panelBounds;
  panelWindow = new BrowserWindow({
    width: b?.width ?? 920, height: b?.height ?? 660, minWidth: 760, minHeight: 520,
    x: b?.x, y: b?.y, frame: false, titleBarStyle: 'hidden', transparent: true,
    webPreferences: secureWebPreferences(path.join(__dirname, 'preload.js')),
  });
  hardenWindow(panelWindow);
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
  tray.setToolTip('智序');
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
function showCatBubbleWindow(text: string) {
  if (bubbleWindow && !bubbleWindow.isDestroyed()) bubbleWindow.close();
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  const b = widgetWindow.getBounds();
  const display = screen.getDisplayMatching(b);
  const w = 320, h = 92;
  const x = Math.max(display.workArea.x + 8, Math.min(b.x + b.width / 2 - w / 2, display.workArea.x + display.workArea.width - w - 8));
  const aboveY = b.y - h - 12;
  const y = aboveY >= display.workArea.y + 8 ? aboveY : Math.min(b.y + b.height + 12, display.workArea.y + display.workArea.height - h - 8);
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}html,body{margin:0;height:100%;background:transparent;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow:hidden}
    .bubble{position:absolute;left:12px;right:12px;top:10px;bottom:18px;padding:16px 18px;border-radius:22px 22px 22px 7px;background:linear-gradient(135deg,rgba(255,255,255,.98),rgba(255,105,0,.14));border:1px solid rgba(255,255,255,.95);box-shadow:0 14px 38px rgba(30,50,90,.18),inset 0 1px 0 #fff;color:#242424;font-size:14px;line-height:1.55;display:flex;align-items:center;animation:in .36s cubic-bezier(.2,.9,.25,1.15) both}
    .bubble::after{content:'';position:absolute;left:22px;bottom:-8px;width:16px;height:16px;background:inherit;border-right:1px solid rgba(255,255,255,.95);border-bottom:1px solid rgba(255,255,255,.95);transform:rotate(45deg);border-radius:0 0 5px 0}
    @keyframes in{from{opacity:0;transform:translateY(10px) scale(.94)}to{opacity:1;transform:none}}
  </style></head><body><div class="bubble">${text.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] || c))}</div></body></html>`;
  bubbleWindow = new BrowserWindow({
    x: Math.round(x), y: Math.round(y), width: w, height: h,
    transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, resizable: false, focusable: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false },
  });
  bubbleWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  bubbleWindow.once('closed', () => { bubbleWindow = null; });
  setTimeout(() => { if (bubbleWindow && !bubbleWindow.isDestroyed()) bubbleWindow.close(); }, 9000);
}

const PERIOD_END: Record<number, number> = { 1: 8 * 60 + 45, 2: 9 * 60 + 40, 3: 10 * 60 + 45, 4: 11 * 60 + 40, 5: 14 * 60 + 30, 6: 15 * 60 + 25, 7: 16 * 60 + 20, 8: 17 * 60 + 15 };
const planNotified = new Set<string>();

function timeRange(text?: string): { start: number; end: number } | null {
  const m = text?.match(/(\d{1,2})\s*[:：]\s*(\d{2})\s*[-–~至]\s*(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (!m) return null;
  return { start: +m[1] * 60 + +m[2], end: +m[3] * 60 + +m[4] };
}
function dateKeyOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 当日已结束的课/班次自动清理，避免卡片长期显示过期内容 */
function cleanupFinishedPlan() {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const today = dateKeyOf(now);
  const weekday = (now.getDay() + 6) % 7 + 1;
  const schedule = getSchedule();
  const nextEntries = schedule.entries.filter(e => {
    if (e.day !== weekday) return true;
    const range = timeRange(e.time);
    const end = range?.end ?? PERIOD_END[Number(String(e.period).match(/\d+/)?.[0] || 0)];
    return end === undefined || end > minutes;
  });
  if (nextEntries.length !== schedule.entries.length) saveSchedule({ ...schedule, entries: nextEntries });
  const shift = getShiftSchedule();
  const nextShift = shift.entries.filter(e => {
    if (e.date < today) return false;
    if (e.date !== today) return true;
    const range = timeRange(e.time);
    return !range || range.end > minutes;
  });
  if (nextShift.length !== shift.entries.length) saveShiftSchedule({ ...shift, entries: nextShift });
}

/** 快下班、明日安排：通过小猫头顶气泡提示 */
function checkPlanReminders() {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const today = dateKeyOf(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowKey = dateKeyOf(tomorrow);
  const tomorrowDay = (tomorrow.getDay() + 6) % 7 + 1;

  for (const e of getShiftSchedule().entries.filter(e => e.date === today)) {
    const range = timeRange(e.time);
    if (!range) continue;
    const left = range.end - minutes;
    const key = `off-${today}-${e.id}`;
    if (left > 0 && left <= 30 && !planNotified.has(key)) {
      planNotified.add(key);
      showCatBubbleWindow(`快下班了，放松一下～（${e.shift}${e.time ? ` ${e.time}` : ''}）`);
    }
  }

  if (now.getHours() === 20 && !planNotified.has(`tomorrow-${today}`)) {
    planNotified.add(`tomorrow-${today}`);
    const shift = getShiftSchedule().entries.find(e => e.date === tomorrowKey);
    if (shift) {
      showCatBubbleWindow(`明天上${shift.shift}${shift.time ? `（${shift.time}）` : ''}，早点休息～`);
      return;
    }
    const course = getSchedule().entries.find(e => e.day === tomorrowDay);
    if (course) showCatBubbleWindow(`明天有${course.title}${course.time ? `（${course.time}）` : ''}，记得准备～`);
  }
}

async function startScreenshot(openPanelOnCommit = true): Promise<string | null> {
  if (shotWindow && !shotWindow.isDestroyed()) return null;
  shotOpenPanel = openPanelOnCommit;
  shotRealtime = !!getSettings().realtimeCapture;
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  shotDisplay = display;
  shotScale = display.scaleFactor;
  // 截图时暂时隐藏主面板，避免它挡住要截取的屏幕内容
  shotPanelWasVisible = !!panelWindow && !panelWindow.isDestroyed() && panelWindow.isVisible();
  if (shotPanelWasVisible) panelWindow?.hide();

  return new Promise<string | null>((resolve) => {
    shotResolve = resolve;
    shotCommitting = false;
    try {
      shotWindow = new BrowserWindow({
        x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
        frame: false, fullscreen: true, alwaysOnTop: true, skipTaskbar: true, show: false, transparent: true,
        webPreferences: secureWebPreferences(path.join(__dirname, 'preload.js')),
      });
      const win = shotWindow;
      hardenWindow(win);
      shotWindow.loadURL(rendererUrl('screenshot'));
      shotWindow.once('ready-to-show', () => {
        win.webContents.send(IPC.shotRealtime, shotRealtime);
        if (shotRealtime) { win.setOpacity(1); win.show(); return; }
        // 截图层先以完全透明状态存在，抓屏完成后再显示，避免把自己（灰底）截进去
        win.setOpacity(0);
        win.show();
        void (async () => {
          try {
            shotImage = await captureDisplay(display);
            if (shotWindow !== win || win.isDestroyed() || !shotImage || shotImage.isEmpty()) return;
            win.webContents.send(IPC.shotImage, shotImage.toDataURL());
            win.setOpacity(1);
          } catch {
            if (shotWindow === win && !win.isDestroyed()) win.close();
          }
        })();
      });
      shotWindow.on('closed', () => {
        shotWindow = null; shotImage = null; shotCommitting = false;
        if (shotPanelWasVisible && panelWindow && !panelWindow.isDestroyed()) panelWindow.show();
        shotPanelWasVisible = false;
        if (shotResolve) { const r = shotResolve; shotResolve = null; r(null); }
      });
    } catch {
      if (shotPanelWasVisible && panelWindow && !panelWindow.isDestroyed()) panelWindow.show();
      shotPanelWasVisible = false;
      if (shotResolve) { const r = shotResolve; shotResolve = null; r(null); }
      if (shotWindow && !shotWindow.isDestroyed()) shotWindow.close();
    }
  });
}

async function commitShot(rect: { x: number; y: number; width: number; height: number }) {
  const win = shotWindow;
  if (!win || win.isDestroyed() || shotCommitting) return;
  shotCommitting = true;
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
    webPreferences: secureWebPreferences(path.join(__dirname, 'preload.js')),
  });
  hardenWindow(reminderWindow);
  reminderWindow.loadURL(rendererUrl('reminder'));
  reminderWindow.webContents.once('did-finish-load', () => reminderWindow?.webContents.send(IPC.reminderData, pendingReminder));
  reminderWindow.on('closed', () => { reminderWindow = null; });
}

function stopRepeat() { if (repeatTimer) { clearInterval(repeatTimer); repeatTimer = null; } pendingReminder = null; }

// 「稍后提醒」：间隔递增 + 次数上限，避免用户一直点稍后却被无限打扰
const SNOOZE_STEPS_MIN = [10, 20, 40];
let snoozeCount = 0;
let snoozeTimer: NodeJS.Timeout | null = null;

function cancelSnooze() {
  if (snoozeTimer) { clearTimeout(snoozeTimer); snoozeTimer = null; }
}

function resetSnooze() {
  cancelSnooze();
  snoozeCount = 0;
}

function snoozeReminder() {
  const pending = pendingReminder;
  reminderWindow?.close();
  if (!pending) return;
  cancelSnooze();
  if (snoozeCount >= SNOOZE_STEPS_MIN.length) {
    // 达到上限：转系统通知收尾，不再占用屏幕
    const limit = SNOOZE_STEPS_MIN.length;
    stopRepeat();
    snoozeCount = 0;
    systemNotify(pending.title, `${pending.body}\n\n（已推迟 ${limit} 次，本次提醒到此结束）`);
    return;
  }
  const minutes = SNOOZE_STEPS_MIN[snoozeCount];
  snoozeCount += 1;
  snoozeTimer = setTimeout(() => {
    snoozeTimer = null;
    if (getSettings().popupReminderEnabled) showReminderPopup(pending.title, pending.body);
    else systemNotify(pending.title, pending.body);
  }, minutes * 60 * 1000);
}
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
  resetSnooze();
  if (settings.repeatReminderEnabled) startRepeat();
}

function checkReminders() {
  const settings = getSettings();
  const now = new Date();
  const seenAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dateKey = seenAt;
  // 用「分钟数」比较时间，避免 "9:00" >= "08:00" 为 false 的字符串比较陷阱
  const minutes = now.getHours() * 60 + now.getMinutes();
  const atOrAfter = (hhmm: string | undefined, fallback: string): boolean => {
    const raw = (hhmm || fallback).trim();
    const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
    if (!m) return minutes >= parseHm(fallback);
    return minutes >= Number(m[1]) * 60 + Number(m[2]);
  };
  const todos = getTodos().filter(t => !t.done);

  if (settings.dailyReminderEnabled && atOrAfter(settings.dailyReminderTime, '08:00') && lastDailyDate !== dateKey) {
    const todayTodos = todos.filter(t => t.dueDate === dateKey || (t.dueDate && daysLeft(t.dueDate, now) <= 1));
    fireReminder('今日待办', todayTodos.length ? todayTodos.map(t => `· ${t.title}`).join('\n') : '今天没有待办，轻松一下！');
    lastDailyDate = dateKey;
    persistReminderState();
  }

  if (settings.weeklyReminderEnabled && now.getDay() === (settings.weeklyReminderWeekday ?? 1) && atOrAfter(settings.weeklyReminderTime, '08:00')) {
    const weekKey = `W${dateKey}`;
    if (lastWeeklyKey !== weekKey) {
      const info = currentWeekInfo(getCalendar(), now);
      const weekTodos = todos.filter(t => t.dueDate >= info.week.startDate && t.dueDate <= info.week.endDate);
      fireReminder(`本周工作安排 · 第${info.week.week}周`, weekTodos.length ? weekTodos.map(t => `· ${t.title}`).join('\n') : '本周暂无待办');
      lastWeeklyKey = weekKey;
      persistReminderState();
    }
  }

  if (settings.criticalReminderEnabled && atOrAfter(settings.criticalReminderTime, '08:00')) {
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
  return WIDGET_WIDTHS[getSettings().widgetSize === 'wide' ? 'wide' : 'standard'];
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
  const pos = clampWidgetPosition(widgetAnchor.x, widgetAnchor.y, petSize(), petSize());
  widgetAnchor = pos;
  saveSettings({ ...getSettings(), widgetPosition: { x: pos.x, y: pos.y } });
}

function widgetMode(): 'pet' | 'card' {
  return (getSettings().widgetMode || 'pet') === 'card' ? 'card' : 'pet';
}

function targetWidgetRect(expanded: boolean): { x: number; y: number; width: number; height: number } {
  if (!expanded) return { x: widgetAnchor.x, y: widgetAnchor.y, width: petSize(), height: petSize() };
  const w = widgetWidth();
  const workAreaH = screen.getPrimaryDisplay().workArea.height;
  const maxH = Math.max(320, Math.min(900, workAreaH - 80));
  const h = Math.max(120, Math.min(maxH, Math.round(widgetContentHeight)));
  // 猫固定在卡片窗口的右上角：y 不做上移，避免顶部被 clamp 后猫瞬移
  return { x: widgetAnchor.x + petSize() - w, y: widgetAnchor.y, width: w, height: h };
}

function animateWidgetTo(target: ReturnType<typeof targetWidgetRect>, duration = 200) {
  if (!widgetWindow || widgetWindow.isDestroyed()) return;
  if (widgetTweenTimer) { clearInterval(widgetTweenTimer); widgetTweenTimer = null; }
  const from = widgetWindow.getBounds();
  const clamped = clampWidgetPosition(target.x, target.y, target.width, target.height);
  const goal = { ...clamped, width: target.width, height: target.height };
  const apply = (r: { x: number; y: number; width: number; height: number }) => {
    if (!widgetWindow || widgetWindow.isDestroyed()) return;
    const pos = clampWidgetPosition(r.x, r.y, r.width, r.height);
    const current = widgetWindow.getBounds();
    // 尺寸不变时只移动，避免无谓的 resize 触发 WebGL 画布重建
    if (current.width === r.width && current.height === r.height) {
      widgetWindow.setPosition(pos.x, pos.y);
    } else {
      widgetWindow.setBounds({ x: pos.x, y: pos.y, width: r.width, height: r.height });
    }
  };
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
    // Apple 风格：先快后极缓的指数收尾，避免 cubic 的机械感
    const e = 1 - Math.pow(1 - t, 5);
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
  const notify = (value: boolean) => {
    const rect = targetWidgetRect(value);
    const pos = clampWidgetPosition(rect.x, rect.y, rect.width, rect.height);
    widgetWindow?.webContents.send(IPC.widgetExpandedChanged, {
      expanded: value,
      // 以实际落位后的窗口为准反推偏移，边界 clamp 也不会让猫移动
      offsetX: value ? widgetAnchor.x - pos.x : 0,
      offsetY: value ? widgetAnchor.y - pos.y : 0,
    });
  };
  if (widgetExpanded === expanded) { notify(expanded); return; }
  if (collapseResizeTimer) { clearTimeout(collapseResizeTimer); collapseResizeTimer = null; }
  widgetExpanded = expanded;
  if (widgetTweenTimer) { clearInterval(widgetTweenTimer); widgetTweenTimer = null; }
  widgetTweening = false;
  lastWidgetBoundsKey = '';
  const applyBounds = () => {
    if (!widgetWindow || widgetWindow.isDestroyed()) return;
    const rect = targetWidgetRect(widgetExpanded);
    const pos = clampWidgetPosition(rect.x, rect.y, rect.width, rect.height);
    widgetWindow.setBounds({ x: pos.x, y: pos.y, width: rect.width, height: rect.height });
  };
  // 展开：窗口马上到位，卡片 CSS 淡入上滑；
  // 收拢：先让 CSS 把卡片淡出，260ms 后再把窗口缩回猫尺寸，避免“缩到一半再缩回”。
  if (expanded) applyBounds();
  else collapseResizeTimer = setTimeout(() => {
    collapseResizeTimer = null;
    if (widgetExpanded) return;
    applyBounds();
    persistWidgetPosition();
  }, 260);
  notify(expanded);
}

/** 不再做动态 click-through：命中区随猫姿态变化会反复开关忽略鼠标，
 *  造成拖拽丢事件/抖动。整个悬浮窗始终可接收拖动与双击。 */
function updateWidgetClickThrough() {
  if (!widgetWindow || widgetWindow.isDestroyed() || !widgetIgnoresMouse) return;
  widgetIgnoresMouse = false;
  widgetWindow.setIgnoreMouseEvents(false);
}

function monitorWidgetHover() {
  updateWidgetClickThrough();
  if (Date.now() < autoMoveSuppressedUntil) return;
  if (!widgetWindow || widgetWindow.isDestroyed() || widgetMode() === 'card' || widgetTweening || widgetUserDragging) return;
  // 3D 小猫要能直接拖动：悬停不再自动展开卡片，改为双击小猫展开
  if (!widgetExpanded) return;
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
  // 上限放宽到屏幕工作区高度，避免待办多时被硬截断
  const workAreaH = screen.getPrimaryDisplay().workArea.height;
  const maxH = Math.max(320, Math.min(900, workAreaH - 80));
  const h = Math.max(120, Math.min(maxH, Math.round(target)));
  if (Math.abs(h - widgetContentHeight) <= 4) return;
  widgetContentHeight = h;
  // 展开/收拢补间期间忽略 ResizeObserver 的高度回传，避免打断 280ms 动画
  if (widgetTweening) return;
  animateWidgetTo(targetWidgetRect(true), 140);
}

function applyWidgetMode() {
  const mode = widgetMode();
  if (mode === 'card') setWidgetExpanded(true);
  else setWidgetExpanded(false);
  widgetWindow?.webContents.send(IPC.settingsChanged, getSettings());
}

/** 桌面猫跟随全局键鼠：系统钩子捕获后按窗口位置换算并转发 */
function syncGlobalInput() {
  const s = getSettings();
  const wantsKeys = !!s.catFollowKeys && s.catGlobalKeys !== false;
  const wantsMouse = s.catGlobalMouse !== false;
  const wanted = wantsKeys || wantsMouse;
  if (!wanted) { stopGlobalInput(); return; }
  startGlobalInput((event) => {
    if (!widgetWindow || widgetWindow.isDestroyed()) return;
    if (event.type === 'keydown' || event.type === 'keyup') {
      widgetWindow.webContents.send(IPC.globalKey, event);
      return;
    }
    const mouse = event as GlobalMouseEvent;
    const b = widgetWindow.getBounds();
    // uiohook 报的是物理像素，BrowserWindow bounds 是 DIP；先转换，否则缩放屏上坐标会偏掉
    // uiohook 给的是物理像素，Electron API 拼写是 screenToDipPoint（小写 ip）
    const dip = screen.screenToDipPoint({ x: mouse.x, y: mouse.y });
    // 与聚焦时的 7paws pointermove 用同一套窗口相对坐标：近处斜率≈1，远端用 tanh 平滑收束
    const rx = ((dip.x - b.x) / Math.max(1, b.width)) * 2 - 1;
    const ry = ((dip.y - b.y) / Math.max(1, b.height)) * 2 - 1;
    // tanh 在 0 附近导数正好是 1，靠近小猫时与窗口内监听同样灵敏
    const ndcX = Math.tanh(rx);
    const ndcY = Math.tanh(ry);
    widgetWindow.webContents.send(IPC.globalMouse, { ...mouse, ndcX, ndcY });
  });
}

/** 读取文本文件，遇到 GBK/GB18030 编码的 CSV 时自动回退 */
function readTextFile(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  const utf8 = buf.toString('utf8');
  if (!utf8.includes('\uFFFD')) return utf8.replace(/^\uFEFF/, '');
  try { return new TextDecoder('gb18030').decode(buf); } catch { return utf8.replace(/^\uFEFF/, ''); }
}

async function readScheduleSource(filePath: string): Promise<{ text: string; hint?: ScheduleType }> {
  const ext = path.extname(filePath).toLowerCase();
  const name = path.basename(filePath);
  const hint: ScheduleType | undefined = /排班|值班|shift|roster/i.test(name)
    ? 'shift'
    : /课表|课程|class|course|timetable/i.test(name) ? 'course' : undefined;

  if (ext === '.xlsx' || ext === '.xls') {
    const book = XLSX.readFile(filePath, { type: 'file' });
    const text = book.SheetNames
      .map(sheetName => sheetToTsv(book.Sheets[sheetName]))
      .filter(Boolean)
      .join('\n');
    return { text, hint };
  }
  if (ext === '.pdf') return { text: await extractPdfText(filePath), hint };
  if (['.png', '.jpg', '.jpeg', '.bmp', '.webp'].includes(ext)) {
    const mime = ext === '.jpg' ? 'jpeg' : ext.slice(1);
    const dataUrl = `data:image/${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
    return { text: await recognizeImage(dataUrl, { preserveLayout: true }), hint };
  }
  return { text: readTextFile(filePath), hint };
}

function setupIPC() {
  ipcMain.handle(IPC.getTodos, () => getTodos());
  ipcMain.handle(IPC.addTodo, (_e, todo) => { const list = getTodos(); list.unshift(sanitizeNewTodo(todo)); saveTodos(list); return list; });
  ipcMain.handle(IPC.addTodos, (_e, list: unknown) => {
    const incoming = Array.isArray(list) ? list : [];
    if (incoming.length === 0) return 0;
    const existing = getTodos();
    const ids = new Set(existing.map((t) => t.id));
    const added = incoming
      .map((raw) => sanitizeNewTodo(raw))
      .filter((t) => !ids.has(t.id) && t.title.trim() && t.dueDate);
    if (added.length === 0) return 0;
    // 单次写入：先统一 unshift，再一次性落盘
    saveTodos([...added.reverse(), ...existing]);
    return added.length;
  });
  ipcMain.handle(IPC.updateTodo, (_e, todo) => {
    const list = getTodos(); const i = list.findIndex(t => t.id === todo.id);
    if (i >= 0) {
      const old = list[i];
      if (todo.done && !old.done && old.recurrence && old.recurrence !== 'none' && old.dueDate) {
        list[i] = { ...old, done: true };
        const spawned = spawnNextRecurrence(old);
        if (spawned) list.unshift(spawned);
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
      const skipDates = [...(t.skipDates || []), t.dueDate].slice(-200);
      const next = nextRecurrenceDate(t.dueDate, t.recurrence || 'weekly', skipDates, {
        interval: t.recurrenceInterval,
        weekday: t.recurrenceWeekday,
        endDate: t.recurrenceEnd,
        anchorDay: t.recurrenceAnchorDay,
      });
      list[idx] = next
        ? { ...t, dueDate: next, skipDates, lastNotified: undefined }
        : { ...t, done: true, recurrence: 'none' };
    } else if (mode === 'series' && t.recurrence && t.recurrence !== 'none' && t.dueDate) {
      list[idx] = { ...t, done: true };
      const spawned = spawnNextRecurrence(t);
      if (spawned) list.unshift(spawned);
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
    const oldPetSize = petSize();
    saveSettings(settings);
    app.setLoginItemSettings({ openAtLogin: !!settings.autoLaunch });
    registerShortcut();
    syncGlobalInput();
    if (!settings.repeatReminderEnabled) stopRepeat();
    if (oldMode !== widgetMode()) {
      applyWidgetMode();
    } else if (widgetExpanded && oldSize !== settings.widgetSize) {
      animateWidgetTo(targetWidgetRect(true), 180);
    } else if (!widgetExpanded && oldPetSize !== petSize()) {
      placeWidget(widgetAnchor.x, widgetAnchor.y, petSize(), petSize());
      persistWidgetPosition();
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
    const r = await dialog.showSaveDialog({ defaultPath: '智序-日志.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.copyFileSync(getLogPath(), r.filePath); return true;
  });
  ipcMain.handle(IPC.exportIcs, async () => {
    const r = await dialog.showSaveDialog({ defaultPath: `待办-${new Date().toISOString().slice(0, 10)}.ics`, filters: [{ name: 'iCalendar', extensions: ['ics'] }] });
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
  ipcMain.handle(IPC.uninstallApp, async (_e, keepData?: boolean) => {
    await unregisterSystemReminders();
    app.setLoginItemSettings({ openAtLogin: false });

    if (!app.isPackaged) return true;

    // 保留数据时，先导出一份完整备份到桌面，避免用户在重装前丢失内容
    if (keepData) {
      try {
        const stamp = new Date().toISOString().slice(0, 10);
        const backupPath = path.join(app.getPath('desktop'), `智序-卸载备份-${stamp}.json`);
        fs.writeFileSync(backupPath, JSON.stringify(exportAll(), null, 2), 'utf-8');
        logEvent('INFO', 'uninstall backup written', { backupPath });
      } catch (e: unknown) {
        logEvent('ERROR', 'uninstall backup failed', e instanceof Error ? e.message : String(e));
      }
    }

    const installDir = path.dirname(process.execPath);
    let uninstaller: string | undefined;
    try {
      uninstaller = fs.readdirSync(installDir).find((f) => /^Uninstall .*\.exe$/i.test(f));
    } catch {
      uninstaller = undefined;
    }
    if (uninstaller) {
      try {
        const child = spawn(path.join(installDir, uninstaller), ['/S'], { detached: true, windowsHide: true, stdio: 'ignore' });
        child.unref();
      } catch (e: unknown) {
        logEvent('ERROR', 'uninstaller launch failed', e instanceof Error ? e.message : String(e));
      }
    } else {
      logEvent('WARN', 'uninstaller not found, data will be kept', { installDir });
      return true;
    }

    if (keepData) {
      // 仅清理缓存与日志，保留 todos.json 等业务数据
      const dataDir = app.getPath('userData');
      setTimeout(() => {
        for (const name of ['logs', 'ocr-tmp', 'Cache', 'GPUCache', 'Code Cache']) {
          try { fs.rmSync(path.join(dataDir, name), { recursive: true, force: true }); } catch { /* ignore */ }
        }
        app.quit();
      }, 1800);
      return true;
    }

    const dataDir = app.getPath('userData');
    // 改名前后可能各留一份目录，彻底卸载时一并清掉
    const wipeDirs = [
      dataDir,
      ...['智序', '校园待办提醒', '待办提醒'].map(n => path.join(process.env.LOCALAPPDATA || '', n)),
      ...['待办提醒', 'school-todo-reminder'].map(n => path.join(app.getPath('appData'), n)),
    ];
    setTimeout(() => {
      for (const dir of new Set(wipeDirs)) {
        if (!dir) continue;
        try { if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
      app.quit();
    }, 1800);
    return true;
  });

  ipcMain.handle(IPC.ocrImage, async (_e, imageBase64) => {
    // 每次识别独立可取消，避免上一次超时任务拖住新任务
    const controller = new AbortController();
    activeOcr?.abort();
    activeOcr = controller;
    try {
      const s = getSettings();
      if (s.aiApiKey && s.aiConsent) {
        try {
          const aiText = await recognizeImageText(s, imageBase64);
          if (aiText) return aiText;
        } catch { /* 降级到本地 OCR */ }
      }
      return await recognizeImage(imageBase64, { signal: controller.signal });
    } finally {
      if (activeOcr === controller) activeOcr = null;
    }
  });
  ipcMain.handle(IPC.extractTodos, async (_e, text, imageBase64) => {
    const settings = getSettings();
    let source = text;
    if (imageBase64 && !source.trim()) source = await recognizeImage(imageBase64);
    const local = parseTodosPipeline(source, settings.extractRulesJson).items
      .map(i => ({ ...i, source: imageBase64 ? 'ocr' as const : 'local' as const }));
    if (settings.aiApiKey && settings.aiConsent) {
      try {
        const ai = await aiExtractTodos(settings, source, imageBase64);
        return fuseTodos(ai, local);
      } catch { /* 降级到本地识别 */ }
    }
    return local;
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
      throw new Error(`计划表解析失败：${e.message || '未知错误'}`);
    }
  });

  ipcMain.handle(IPC.getSchedule, () => getSchedule());
  ipcMain.handle(IPC.setSchedule, (_e, schedule) => { saveSchedule(schedule); return schedule; });
  ipcMain.handle(IPC.getShiftSchedule, () => getShiftSchedule());
  ipcMain.handle(IPC.setShiftSchedule, (_e, schedule) => { saveShiftSchedule(schedule); return schedule; });
  ipcMain.handle(IPC.importScheduleFile, async (_e, options?: { ai?: boolean }) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: '课表文件', extensions: ['xlsx', 'xls', 'csv', 'txt', 'pdf', 'png', 'jpg', 'jpeg', 'bmp', 'webp'] },
      ],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    try {
      const { text, hint } = await readScheduleSource(result.filePaths[0]);
      // 先走本地规则解析；结果为空时，只要配了 AI 就用 AI 兜底
      let schedule = parseScheduleText(text, hint === 'shift' ? 'course' : hint);
      schedule.type = 'course';
      schedule.sourcePath = result.filePaths[0];
      const settings = getSettings();
      const aiReady = !!(settings.aiApiKey && settings.aiBaseUrl && settings.aiModel);
      if (options?.ai !== false && aiReady && looksUnreliableCourse(schedule, text)) {
        try {
          const entries = dedupeScheduleEntries(await aiParseCourseSchedule(settings, text, schedule.periods), 'course');
          if (entries.length) {
            schedule.entries = entries;
            schedule.importedAt = Date.now();
            schedule.parserVersion = 3;
            logEvent('INFO', 'course import via ai', { entries: entries.length });
          }
        } catch (aiError: any) {
          logEvent('WARN', 'course import ai fallback failed', { message: String(aiError?.message || aiError) });
        }
      }
      saveSchedule(schedule);
      return schedule;
    } catch (e: any) {
      throw new Error(`课表导入失败：${e?.message || '未知错误'}`);
    }
  });

  ipcMain.handle(IPC.importShiftFile, async (_e, options?: { ai?: boolean }) => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: '排班表', extensions: ['xlsx', 'xls', 'csv', 'txt', 'pdf', 'png', 'jpg', 'jpeg', 'bmp', 'webp'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    try {
      const { text } = await readScheduleSource(result.filePaths[0]);
      const baseName = path.basename(result.filePaths[0]).replace(/\.[^.]+$/, '');
      let schedule = parseShiftText(text, new Date(), baseName);
      schedule.sourcePath = result.filePaths[0];
      const settings = getSettings();
      const aiReady = !!(settings.aiApiKey && settings.aiBaseUrl && settings.aiModel);
      if (options?.ai !== false && aiReady && looksUnreliableShift(schedule, text)) {
        try {
          const entries = dedupeScheduleEntries(await aiParseShiftSchedule(settings, text), 'shift');
          if (entries.length) {
            schedule = {
              ...schedule,
              entries,
              members: [...new Set(entries.map(e => e.employee))],
              importedAt: Date.now(),
              parserVersion: 3,
            };
            logEvent('INFO', 'shift import via ai', { entries: entries.length });
          }
        } catch (aiError: any) {
          logEvent('WARN', 'shift import ai fallback failed', { message: String(aiError?.message || aiError) });
        }
      }
      saveShiftSchedule(schedule);
      return schedule;
    } catch (e: any) {
      throw new Error(`排班表导入失败：${e?.message || '未知错误'}`);
    }
  });

  ipcMain.handle(IPC.testAI, async () => {
    try {
      const r = await aiTestConnection(getSettings());
      logEvent(r.ok ? 'INFO' : 'WARN', 'ai test connection', { ok: r.ok, latencyMs: r.latencyMs });
      return r;
    } catch (e: any) {
      return { ok: false, message: String(e?.message || e || '测试失败') };
    }
  });

  ipcMain.handle(IPC.exportData, async () => {
    const result = await dialog.showSaveDialog({ defaultPath: `待办备份-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (result.canceled || !result.filePath) return false;
    fs.writeFileSync(result.filePath, JSON.stringify(exportAll(), null, 2), 'utf-8'); return true;
  });
  ipcMain.handle(IPC.importData, async (_e, mode: 'merge' | 'replace' = 'merge') => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (result.canceled || !result.filePaths[0]) return false;
    let data: unknown;
    try {
      const raw = fs.readFileSync(result.filePaths[0], 'utf-8');
      data = JSON.parse(raw);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '未知错误';
      logEvent('ERROR', 'import parse failed', msg);
      throw new Error(`备份文件无法解析：${msg}`);
    }
    const report = mode === 'replace' ? replaceBackup(data) : mergeBackup(data);
    if (report.errors.length) throw new Error(report.errors.join('；'));
    logEvent('INFO', 'import applied', { mode, applied: report.applied, repaired: report.repaired });
    return { ok: true, mode, applied: report.applied, repaired: report.repaired, warnings: report.warnings };
  });

  ipcMain.on(IPC.widgetOpacity, (_e, opacity) => {
    saveSettings({ ...getSettings(), opacity });
    widgetWindow?.webContents.send(IPC.widgetOpacity, opacity);
  });
  ipcMain.handle(IPC.getWidgetPosition, () => {
    const b = widgetWindow?.getBounds(); return { x: b?.x ?? 0, y: b?.y ?? 0 };
  });
  ipcMain.on(IPC.setWidgetPosition, (_e, x, y) => {
    if (widgetTweenTimer) { clearInterval(widgetTweenTimer); widgetTweenTimer = null; widgetTweening = false; }
    if (!widgetWindow || widgetWindow.isDestroyed()) return;
    if (!widgetDragSize.width || !widgetDragSize.height) {
      const b = widgetWindow.getBounds();
      widgetDragSize = { width: b.width, height: b.height };
      // 一次拖拽锁定同一工作区，避免光标经过显示器边缘时边界反复切换导致抖动
      widgetDragWorkArea = (screen.getDisplayMatching({ x: b.x, y: b.y, width: b.width, height: b.height }) || screen.getPrimaryDisplay()).workArea;
    }
    const { width, height } = widgetDragSize;
    const area = widgetDragWorkArea || screen.getPrimaryDisplay().workArea;
    const margin = 8;
    const pos = {
      x: Math.round(Math.min(Math.max(Math.round(x), area.x + margin), Math.max(area.x + margin, area.x + area.width - width - margin))),
      y: Math.round(Math.min(Math.max(Math.round(y), area.y + margin), Math.max(area.y + margin, area.y + area.height - height - margin))),
    };
    widgetUserDragging = true;
    widgetOutsideSince = 0;
    autoMoveSuppressedUntil = Date.now() + 400;
    // 1:1 跟手：只移动位置，不做阻尼插值（rAF 合并已避免事件洪泛）
    widgetWindow.setPosition(pos.x, pos.y);
    widgetAnchor = widgetExpanded
      ? { x: pos.x + width - petSize(), y: pos.y + height - petSize() }
      : { x: pos.x, y: pos.y };
  });
  ipcMain.on(IPC.setHitRegions, (_e, regions) => {
    widgetHitRegions = Array.isArray(regions) ? regions.slice(0, 12) : [];
  });
  ipcMain.on(IPC.saveWidgetPosition, () => persistWidgetPosition());
  ipcMain.on(IPC.resizeWidget, (_e, height) => animateWidgetHeight(height));
  ipcMain.on(IPC.setWidgetExpanded, (_e, expanded) => setWidgetExpanded(!!expanded));
  ipcMain.on(IPC.widgetDragEnd, () => {
    const b = widgetWindow?.getBounds();
    widgetUserDragging = false;
    autoMoveSuppressedUntil = Date.now() + 400;
    widgetDragSize = { width: 0, height: 0 };
    widgetDragWorkArea = null;
    lastWidgetBoundsKey = '';
    if (!b) return;
    placeWidget(b.x, b.y, b.width, b.height);
    const placed = widgetWindow?.getBounds() || b;
    widgetAnchor = widgetExpanded
      ? { x: placed.x + placed.width - petSize(), y: placed.y + placed.height - petSize() }
      : { x: placed.x, y: placed.y };
    persistWidgetPosition();
  });
  ipcMain.on(IPC.widgetHover, () => { /* 收拢/展开由 setWidgetExpanded 控制，不再贴边隐藏 */ });
  ipcMain.on(IPC.setReducedMotion, (_e, value) => { reducedMotion = !!value; });

  ipcMain.handle(IPC.wechatScreenshot, () => startScreenshot(true));
  ipcMain.handle(IPC.widgetScan, () => startScreenshot(false));
  ipcMain.on(IPC.shotCommit, (_e, rect) => { commitShot(rect); });
  ipcMain.on(IPC.shotCancel, () => cancelShot());

  ipcMain.on(IPC.reminderDismiss, () => { resetSnooze(); stopRepeat(); reminderWindow?.close(); });
  ipcMain.on(IPC.reminderSnooze, () => { snoozeReminder(); });

  ipcMain.on(IPC.windowMinimize, () => panelWindow?.minimize());
  ipcMain.on(IPC.windowClose, () => panelWindow?.close());
  ipcMain.on(IPC.openExternal, (_e, url) => { openExternalSafe(url); });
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
  cleanOcrTemp();
  consumeBackgroundNotifications();
  logEvent('INFO', 'app start', { version: app.getVersion() });
  telemetry('app_start');
  installPermissionPolicies();
  setupIPC(); createWidget(); createTray(); registerShortcut(); syncGlobalInput();
  widgetHoverTimer = setInterval(monitorWidgetHover, 120);
  if (app.isPackaged && getSettings().autoCheckUpdate) {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
  app.setLoginItemSettings({ openAtLogin: !!getSettings().autoLaunch });
  reminderTimer = setInterval(checkReminders, 30000);
  setInterval(() => { cleanupFinishedPlan(); checkPlanReminders(); }, 60000);
  setTimeout(() => { cleanupFinishedPlan(); checkPlanReminders(); }, 4000);
  checkReminders();
});
app.on('activate', () => { if (!widgetWindow) createWidget(); });
app.on('will-quit', () => {
  if (collapseResizeTimer) clearTimeout(collapseResizeTimer);
  stopGlobalInput();
  globalShortcut.unregisterAll();
  if (reminderTimer) clearInterval(reminderTimer);
  if (repeatTimer) clearInterval(repeatTimer);
  if (widgetHoverTimer) clearInterval(widgetHoverTimer);
  if (widgetTweenTimer) clearInterval(widgetTweenTimer);
});
}
