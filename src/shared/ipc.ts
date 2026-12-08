import type { CalendarData, ExtractedTodo, NotificationRecord, Settings, Todo } from './types';

/** 导入结果：告知用户实际写入了哪些数据段、修复了多少异常条目 */
export interface ImportReport {
  ok?: boolean;
  mode?: 'merge' | 'replace';
  applied: string[];
  repaired: number;
  warnings: string[];
}

/** 所有 IPC 通道集中定义，避免拼写漂移 */
export const IPC = {
  getTodos: 'get-todos',
  addTodo: 'add-todo',
  addTodos: 'add-todos',
  updateTodo: 'update-todo',
  completeTodo: 'complete-todo',
  deleteTodo: 'delete-todo',
  undoDelete: 'undo-delete',
  reorderTodos: 'reorder-todos',
  getSettings: 'get-settings',
  setSettings: 'set-settings',
  getCalendar: 'get-calendar',
  getWeekInfo: 'get-week-info',
  setCalendar: 'set-calendar',
  updateCalendarWeek: 'update-calendar-week',
  getSchedule: 'get-schedule',
  setSchedule: 'set-schedule',
  importScheduleFile: 'import-schedule-file',
  getShiftSchedule: 'get-shift-schedule',
  setShiftSchedule: 'set-shift-schedule',
  importShiftFile: 'import-shift-file',
  getNotifications: 'get-notifications',
  clearNotifications: 'clear-notifications',
  markNotificationHandled: 'mark-notification-handled',
  exportIcs: 'export-ics',
  exportLogs: 'export-logs',
  ocrImage: 'ocr-image',
  extractTodos: 'extract-todos',
  importCalendarPdf: 'import-calendar-pdf',
  exportData: 'export-data',
  importData: 'import-data',
  widgetScan: 'widget-scan',
  wechatScreenshot: 'wechat-screenshot',
  getWidgetPosition: 'get-widget-position',
  testAI: 'test-ai',
  checkForUpdates: 'check-for-updates',
  registerSystemReminder: 'register-system-reminder',
  unregisterSystemReminder: 'unregister-system-reminder',
  uninstallApp: 'uninstall-app',
  setWidgetExpanded: 'set-widget-expanded',
  widgetExpandedChanged: 'widget-expanded-changed',
  // send / event channels
  widgetOpacity: 'widget-opacity',
  setWidgetPosition: 'set-widget-position',
  saveWidgetPosition: 'save-widget-position',
  resizeWidget: 'resize-widget',
  widgetDragEnd: 'widget-drag-end',
  widgetHover: 'widget-hover',
  globalKey: 'global-key',
  catBubble: 'cat-bubble',
  globalMouse: 'global-mouse',
  setHitRegions: 'set-hit-regions',
  setReducedMotion: 'set-reduced-motion',
  shotCommit: 'shot-commit',
  shotCancel: 'shot-cancel',
  reminderDismiss: 'reminder-dismiss',
  reminderSnooze: 'reminder-snooze',
  windowMinimize: 'window-minimize',
  windowClose: 'window-close',
  openExternal: 'open-external',
  openPanel: 'open-panel',
  settingsChanged: 'settings-changed',
  shotResult: 'shot-result',
  shotImage: 'shot-image',
  shotRealtime: 'shot-realtime',
  navigate: 'navigate',
  focusQuickAdd: 'focus-quick-add',
  reminderData: 'reminder-data',
} as const;

export interface IpcInvokeMap {
  'get-todos': { args: []; result: Todo[] };
  'add-todo': { args: [Todo]; result: Todo[] };
  'add-todos': { args: [Todo[]]; result: number };
  'update-todo': { args: [Todo]; result: Todo[] };
  'complete-todo': { args: [string, 'once' | 'series' | 'skip' | 'end']; result: Todo[] };
  'delete-todo': { args: [string]; result: Todo[] };
  'undo-delete': { args: []; result: Todo[] };
  'reorder-todos': { args: [string[]]; result: Todo[] };
  'get-settings': { args: []; result: Settings };
  'set-settings': { args: [Settings]; result: Settings };
  'get-calendar': { args: []; result: CalendarData };
  'get-week-info': { args: []; result: any };
  'set-calendar': { args: [CalendarData]; result: CalendarData };
  'update-calendar-week': { args: [any]; result: CalendarData };
  'get-schedule': { args: []; result: any };
  'set-schedule': { args: [any]; result: any };
  'import-schedule-file': { args: []; result: any };
  'get-shift-schedule': { args: []; result: any };
  'set-shift-schedule': { args: [any]; result: any };
  'import-shift-file': { args: []; result: any };
  'get-notifications': { args: []; result: NotificationRecord[] };
  'clear-notifications': { args: []; result: boolean };
  'mark-notification-handled': { args: [string]; result: NotificationRecord[] };
  'export-ics': { args: []; result: boolean };
  'export-logs': { args: []; result: boolean };
  'ocr-image': { args: [string]; result: string };
  'extract-todos': { args: [string, string?]; result: ExtractedTodo[] };
  'import-calendar-pdf': { args: []; result: any };
  'export-data': { args: []; result: boolean };
  'import-data': { args: [('merge' | 'replace')?]; result: ImportReport };
  'widget-scan': { args: []; result: string | null };
  'wechat-screenshot': { args: []; result: string | null };
  'get-widget-position': { args: []; result: { x: number; y: number } };
  'check-for-updates': { args: []; result: string };
  'register-system-reminder': { args: []; result: { ok: boolean; message: string } };
  'unregister-system-reminder': { args: []; result: boolean };
  'uninstall-app': { args: [boolean?]; result: boolean };
  'set-widget-expanded': { args: [boolean]; result: void };
  'test-ai': { args: []; result: { ok: boolean; message: string; latencyMs?: number } };
}

export type IpcInvokeChannel = keyof IpcInvokeMap;
