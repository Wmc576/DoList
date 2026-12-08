import type { CalendarData, ExtractedTodo, NotificationRecord, ScheduleData, Settings, ShiftData, Todo } from '../shared/types';

interface WeekInfoResult {
  week: { week: number; startDate: string; endDate: string; note: string };
  inSemester: boolean;
  message?: string;
}

export interface ElectronAPI {
  getTodos(): Promise<Todo[]>;
  addTodo(todo: Todo): Promise<Todo[]>;
  /** 批量写入，返回实际新增条数（单次 IPC，避免逐条落盘） */
  addTodos(todos: Todo[]): Promise<number>;
  updateTodo(todo: Todo): Promise<Todo[]>;
  deleteTodo(id: string): Promise<Todo[]>;
  undoDelete(): Promise<Todo[]>;
  completeTodo(id: string, mode: 'once' | 'series' | 'skip' | 'end'): Promise<Todo[]>;
  reorderTodos(ids: string[]): Promise<Todo[]>;
  getSettings(): Promise<Settings>;
  setSettings(s: Settings): Promise<Settings>;
  getCalendar(): Promise<CalendarData>;
  getWeekInfo(): Promise<WeekInfoResult>;
  setCalendar(cal: CalendarData): Promise<CalendarData>;
  updateCalendarWeek(week: any): Promise<CalendarData>;
  getSchedule(): Promise<ScheduleData>;
  setSchedule(schedule: ScheduleData): Promise<ScheduleData>;
  importScheduleFile(): Promise<ScheduleData | null>;
  getShiftSchedule(): Promise<ShiftData>;
  setShiftSchedule(schedule: ShiftData): Promise<ShiftData>;
  importShiftFile(): Promise<ShiftData | null>;
  getNotifications(): Promise<NotificationRecord[]>;
  clearNotifications(): Promise<boolean>;
  markNotificationHandled(id: string): Promise<import('../shared/types').NotificationRecord[]>;
  exportIcs(): Promise<boolean>;
  exportLogs(): Promise<boolean>;
  checkForUpdates(): Promise<string>;
  /** 设置页「测试连接」：验证地址/密钥/模型是否可用 */
  testAI(): Promise<{ ok: boolean; message: string; latencyMs?: number }>;
  registerSystemReminder(): Promise<{ ok: boolean; message: string }>;
  unregisterSystemReminder(): Promise<boolean>;
  uninstallApp(keepData?: boolean): Promise<boolean>;
  extractTodos(text: string, image?: string): Promise<ExtractedTodo[]>;
  importCalendarPdf(): Promise<any>;
  exportData(): Promise<boolean>;
  importData(mode?: 'merge' | 'replace'): Promise<import('../shared/ipc').ImportReport>;
  setWidgetOpacity(opacity: number): void;
  getWidgetPosition(): Promise<{ x: number; y: number }>;
  setWidgetPosition(x: number, y: number): void;
  saveWidgetPosition(): void;
  resizeWidget(height: number): void;
  setWidgetExpanded(expanded: boolean): void;
  widgetDragEnd(): void;
  widgetHover(hovering: boolean): void;
  setReducedMotion(value: boolean): void;
  ocrImage(dataUrl: string): Promise<string>;
  widgetScan(): Promise<string | null>;
  invokeWechatScreenshot(): Promise<string | null>;
  shotCommit(rect: { x: number; y: number; width: number; height: number }): void;
  shotCancel(): void;
  onShotResult(cb: (dataUrl: string | null) => void): void;
  onShotImage(cb: (dataUrl: string) => void): void;
  onShotRealtime(cb: (value: boolean) => void): void;
  onWidgetOpacity(cb: (v: number) => void): void;
  onSettingsChanged(cb: (s: Settings) => void): void;
  onWidgetExpanded(cb: (state: { expanded: boolean; offsetX: number; offsetY: number }) => void): void;
  onCatBubble(cb: (text: string) => void): () => void;
  setHitRegions(regions: { x: number; y: number; width: number; height: number }[]): void;
  onGlobalKey(cb: (event: { type: 'keydown' | 'keyup'; code: string }) => void): () => void;
  onGlobalMouse(cb: (event: {
    type: 'mousemove' | 'mousedown' | 'mouseup' | 'wheel';
    x: number; y: number; ndcX?: number; ndcY?: number;
    button?: 'Left' | 'Middle' | 'Right'; direction?: number;
  }) => void): () => void;
  onReminderData(cb: (d: { title: string; body: string }) => void): void;
  reminderDismiss(): void;
  reminderSnooze(): void;
  windowMinimize(): void;
  windowClose(): void;
  openExternal(url: string): void;
  openPanel(view?: string): void;
  onNavigate(cb: (view: string) => void): void;
  onFocusQuickAdd(cb: () => void): void;
}

declare global {
  interface Window { electronAPI: ElectronAPI }
}

export const api = () => window.electronAPI;
