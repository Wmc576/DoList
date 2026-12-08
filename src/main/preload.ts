import { contextBridge, ipcRenderer } from 'electron';
// 沙箱 preload 不能加载本地模块，这里只保留类型导入；
// 通道名直接写字符串，避免打包后加载本地模块失败导致 electronAPI 未注入。
import type { IpcInvokeChannel, IpcInvokeMap } from '../shared/ipc';

function invoke<K extends IpcInvokeChannel>(channel: K, ...args: IpcInvokeMap[K]['args']): Promise<IpcInvokeMap[K]['result']> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcInvokeMap[K]['result']>;
}

contextBridge.exposeInMainWorld('electronAPI', {
  getTodos: () => invoke('get-todos'),
  addTodo: (todo: any) => invoke('add-todo', todo),
  addTodos: (todos: any[]) => invoke('add-todos', todos),
  updateTodo: (todo: any) => invoke('update-todo', todo),
  deleteTodo: (id: string) => invoke('delete-todo', id),
  undoDelete: () => invoke('undo-delete'),
  completeTodo: (id: string, mode: 'once' | 'series' | 'skip' | 'end') => invoke('complete-todo', id, mode),
  reorderTodos: (ids: string[]) => invoke('reorder-todos', ids),
  getSettings: () => invoke('get-settings'),
  setSettings: (s: any) => invoke('set-settings', s),
  getCalendar: () => invoke('get-calendar'),
  getWeekInfo: () => invoke('get-week-info'),
  setCalendar: (cal: any) => invoke('set-calendar', cal),
  updateCalendarWeek: (week: any) => invoke('update-calendar-week', week),
  getSchedule: () => invoke('get-schedule'),
  setSchedule: (schedule: any) => invoke('set-schedule', schedule),
  importScheduleFile: () => invoke('import-schedule-file'),
  getShiftSchedule: () => invoke('get-shift-schedule'),
  setShiftSchedule: (schedule: any) => invoke('set-shift-schedule', schedule),
  importShiftFile: () => invoke('import-shift-file'),
  getNotifications: () => invoke('get-notifications'),
  clearNotifications: () => invoke('clear-notifications'),
  markNotificationHandled: (id: string) => invoke('mark-notification-handled', id),
  exportIcs: () => invoke('export-ics'),
  exportLogs: () => invoke('export-logs'),
  checkForUpdates: () => invoke('check-for-updates'),
  registerSystemReminder: () => invoke('register-system-reminder'),
  unregisterSystemReminder: () => invoke('unregister-system-reminder'),
  uninstallApp: (keepData?: boolean) => invoke('uninstall-app', keepData),
  extractTodos: (text: string, image?: string) => invoke('extract-todos', text, image),
  importCalendarPdf: () => invoke('import-calendar-pdf'),
  exportData: () => invoke('export-data'),
  importData: (mode?: 'merge' | 'replace') => invoke('import-data', mode),
  ocrImage: (dataUrl: string) => invoke('ocr-image', dataUrl),
  widgetScan: () => invoke('widget-scan'),
  invokeWechatScreenshot: () => invoke('wechat-screenshot'),
  getWidgetPosition: () => invoke('get-widget-position'),
  testAI: () => invoke('test-ai'),
  setWidgetOpacity: (opacity: number) => ipcRenderer.send('widget-opacity', opacity),
  setWidgetPosition: (x: number, y: number) => ipcRenderer.send('set-widget-position', x, y),
  saveWidgetPosition: () => ipcRenderer.send('save-widget-position'),
  resizeWidget: (height: number) => ipcRenderer.send('resize-widget', height),
  setWidgetExpanded: (expanded: boolean) => ipcRenderer.send('set-widget-expanded', expanded),
  widgetDragEnd: () => ipcRenderer.send('widget-drag-end'),
  widgetHover: (hovering: boolean) => ipcRenderer.send('widget-hover', hovering),
  setReducedMotion: (value: boolean) => ipcRenderer.send('set-reduced-motion', value),
  shotCommit: (rect: { x: number; y: number; width: number; height: number }) => ipcRenderer.send('shot-commit', rect),
  shotCancel: () => ipcRenderer.send('shot-cancel'),
  onShotResult: (cb: (dataUrl: string | null) => void) => ipcRenderer.on('shot-result', (_e, dataUrl) => cb(dataUrl)),
  onShotImage: (cb: (dataUrl: string) => void) => ipcRenderer.on('shot-image', (_e, dataUrl) => cb(dataUrl)),
  onShotRealtime: (cb: (value: boolean) => void) => ipcRenderer.on('shot-realtime', (_e, value) => cb(value)),
  onWidgetOpacity: (cb: (v: number) => void) => ipcRenderer.on('widget-opacity', (_e, v) => cb(v)),
  onSettingsChanged: (cb: (s: any) => void) => ipcRenderer.on('settings-changed', (_e, s) => cb(s)),
  onWidgetExpanded: (cb: (state: { expanded: boolean; offsetX: number; offsetY: number }) => void) => ipcRenderer.on('widget-expanded-changed', (_e, state) => cb(state)),
  onCatBubble: (cb: (text: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, text: string) => cb(text);
    ipcRenderer.on('cat-bubble', handler);
    return () => ipcRenderer.removeListener('cat-bubble', handler);
  },
  setHitRegions: (regions: { x: number; y: number; width: number; height: number }[]) => ipcRenderer.send('set-hit-regions', regions),
  onGlobalMouse: (cb: (event: {
    type: 'mousemove' | 'mousedown' | 'mouseup' | 'wheel';
    x: number; y: number; ndcX?: number; ndcY?: number;
    button?: 'Left' | 'Middle' | 'Right'; direction?: number;
  }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, event: Parameters<typeof cb>[0]) => cb(event);
    ipcRenderer.on('global-mouse', handler);
    return () => ipcRenderer.removeListener('global-mouse', handler);
  },
  onGlobalKey: (cb: (event: { type: 'keydown' | 'keyup'; code: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, event: { type: 'keydown' | 'keyup'; code: string }) => cb(event);
    ipcRenderer.on('global-key', handler);
    return () => ipcRenderer.removeListener('global-key', handler);
  },
  onReminderData: (cb: (d: { title: string; body: string }) => void) => ipcRenderer.on('reminder-data', (_e, d) => cb(d)),
  reminderDismiss: () => ipcRenderer.send('reminder-dismiss'),
  reminderSnooze: () => ipcRenderer.send('reminder-snooze'),
  windowMinimize: () => ipcRenderer.send('window-minimize'),
  windowClose: () => ipcRenderer.send('window-close'),
  openExternal: (url: string) => ipcRenderer.send('open-external', url),
  openPanel: (view?: string) => ipcRenderer.send('open-panel', view),
  onNavigate: (cb: (view: string) => void) => ipcRenderer.on('navigate', (_e, view) => cb(view)),
  onFocusQuickAdd: (cb: () => void) => ipcRenderer.on('focus-quick-add', () => cb()),
});
