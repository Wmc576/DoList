import Store from 'electron-store';
import { safeStorage } from 'electron';
import { DEFAULT_SETTINGS, type CalendarData, type NotificationRecord, type ScheduleData, type Settings, type ShiftData, type Todo } from '../shared/types';
import { DEFAULT_CALENDAR } from '../shared/calendar-data';
import { DEFAULT_SCHEDULE } from '../shared/schedule';
import { BACKUP_VERSION, validateBackup } from './backup-validation';

interface StoreSchema {
  todos: Todo[];
  settings: Settings;
  calendar: CalendarData;
  schedule: ScheduleData;
  shiftSchedule: ShiftData;
  notifications: NotificationRecord[];
  /** 提醒触发去重（每日/每周），持久化后重启不会重复弹 */
  reminderState?: { daily: string; weekly: string };
}

export const store = new Store<StoreSchema>({
  defaults: {
    todos: [],
    settings: DEFAULT_SETTINGS,
    calendar: DEFAULT_CALENDAR,
    schedule: DEFAULT_SCHEDULE,
    shiftSchedule: { name: '我的排班表', type: 'shift', members: [], entries: [] },
    notifications: [],
  },
});

const ENC = 'enc:';
const PLAIN = 'plain:';

function encryptKey(value: string): string {
  if (!value) return '';
  if (value.startsWith(ENC) || value.startsWith(PLAIN)) return value;
  if (safeStorage.isEncryptionAvailable()) {
    return ENC + safeStorage.encryptString(value).toString('base64');
  }
  return PLAIN + value;
}

function decryptKey(value: string): string {
  if (!value) return '';
  if (value.startsWith(ENC)) {
    try { return safeStorage.decryptString(Buffer.from(value.slice(ENC.length), 'base64')); }
    catch { return ''; }
  }
  if (value.startsWith(PLAIN)) return value.slice(PLAIN.length);
  return value; // 旧版本明文，自动迁移
}

export function getTodos(): Todo[] { return store.get('todos'); }
export function saveTodos(todos: Todo[]): void { store.set('todos', todos); }

export function getSettings(): Settings {
  const raw = { ...DEFAULT_SETTINGS, ...store.get('settings') };
  return { ...raw, aiApiKey: decryptKey(raw.aiApiKey) };
}

export function saveSettings(settings: Settings): void {
  store.set('settings', { ...settings, aiApiKey: encryptKey(settings.aiApiKey) });
}

export function getCalendar(): CalendarData {
  return { ...DEFAULT_CALENDAR, ...(store.get('calendar') || {}) };
}
export function saveCalendar(calendar: CalendarData): void {
  store.set('calendar', { ...calendar, parserVersion: calendar.parserVersion ?? 1 });
}

const EMPTY_SHIFT: ShiftData = { name: '我的排班表', type: 'shift', members: [], entries: [] };
export function getSchedule(): ScheduleData {
  return { ...DEFAULT_SCHEDULE, ...(store.get('schedule') || {}) };
}
export function saveSchedule(schedule: ScheduleData): void {
  store.set('schedule', { ...schedule, type: 'course', parserVersion: schedule.parserVersion ?? 1 });
}
export function getShiftSchedule(): ShiftData {
  return { ...EMPTY_SHIFT, ...(store.get('shiftSchedule') || {}) };
}
export function saveShiftSchedule(schedule: ShiftData): void {
  store.set('shiftSchedule', { ...schedule, type: 'shift', members: schedule.members || [], parserVersion: schedule.parserVersion ?? 1 });
}

export function getNotifications(): NotificationRecord[] { return store.get('notifications') || []; }
export function saveNotifications(list: NotificationRecord[]): void { store.set('notifications', list); }
export function addNotification(record: NotificationRecord): void {
  const list = getNotifications();
  list.unshift(record);
  store.set('notifications', list.slice(0, 100));
}
export function markNotificationHandled(id: string): NotificationRecord[] {
  const list = getNotifications().map(n => n.id === id ? { ...n, handled: true } : n);
  saveNotifications(list);
  return list;
}

export function runMigrations(): void {
  const raw = store.get('settings') as Partial<Settings> | undefined;
  let version = raw?.schemaVersion ?? 1;
  let settings: Partial<Settings> = { ...(raw || {}) };

  if (version < 2) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      aiApiKey: encryptKey(settings.aiApiKey || ''),
      schemaVersion: 2,
    };
    version = 2;
  }
  if (version < 3) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      updateUrl: settings.updateUrl || '',
      telemetryEnabled: settings.telemetryEnabled ?? false,
      telemetryEndpoint: settings.telemetryEndpoint || '',
      extractRulesJson: settings.extractRulesJson || DEFAULT_SETTINGS.extractRulesJson,
      schemaVersion: 3,
    };
    version = 3;
  }

  if (version < 4) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      widgetMode: settings.widgetMode || 'pet',
      schemaVersion: 4,
    };
    version = 4;
  }

  if (version < 5) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
        schemaVersion: 5,
    };
    version = 5;
  }

  if (version < 6) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      petSize: settings.petSize || 68,
      catCoat: settings.catCoat || 'orange',
      catIdleActions: settings.catIdleActions !== false,
      catSleepMinutes: settings.catSleepMinutes || 10,
      catShowKeyboard: settings.catShowKeyboard !== false,
      catShowMouse: settings.catShowMouse !== false,
      catFollowKeys: !!settings.catFollowKeys,
      catLeftHanded: !!settings.catLeftHanded,
      schemaVersion: 6,
    };
    version = 6;
  }

  if (version < 7) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      catGlobalKeys: settings.catGlobalKeys !== false,
      schemaVersion: 7,
    };
    version = 7;
  }

  if (version < 8) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      catLayout: settings.catLayout || '65',
      catShape: settings.catShape || 'default',
      catFurColor: settings.catFurColor || '',
      catPatchColor: settings.catPatchColor || '',
      catEyeColor: settings.catEyeColor || '',
      // 旧默认 68px / 橘猫升级为示例中的透明暹罗猫悬浮形态
      petSize: settings.petSize && settings.petSize >= 80 ? settings.petSize : 132,
      catCoat: settings.catCoat && settings.catCoat !== 'orange' ? settings.catCoat : 'siamese',
      schemaVersion: 8,
    };
    version = 8;
  }

  if (version < 9) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      // 桌宠按键动作默认走系统级全局键盘监听，窗口未聚焦也生效
      catFollowKeys: true,
      catGlobalKeys: settings.catGlobalKeys !== false,
      schemaVersion: 9,
    };
    version = 9;
  }

  if (version < 10) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      catGlobalMouse: settings.catGlobalMouse !== false,
      schemaVersion: 10,
    };
    version = 10;
  }

  if (version < 11) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      catKeyLabels: settings.catKeyLabels !== false,
      schemaVersion: 11,
    };
    version = 11;
  }

  if (version < 12) {
    settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      catKeyLabels: false,
      schemaVersion: 12,
    };
    version = 12;
  }

  if (version > 1) store.set('settings', settings);

  const cal = store.get('calendar') as any;
  if (cal && Array.isArray(cal.weeks) && cal.weeks.some((w: any) => w.goal === undefined)) {
    cal.weeks = cal.weeks.map((w: any) => ({ ...w, goal: w.goal || '' }));
    store.set('calendar', cal);
  }
}

/** 备份使用原始存储值（密钥保持加密），避免明文泄漏 */
export function exportAll() {
  return {
    todos: getTodos(),
    settings: store.get('settings') || DEFAULT_SETTINGS,
    calendar: getCalendar(),
    schedule: getSchedule(),
    shiftSchedule: getShiftSchedule(),
    notifications: getNotifications(),
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    app: '校园待办提醒',
  };
}

export interface ImportReport {
  /** 实际写入的数据段 */
  applied: string[];
  /** 被修复/丢弃的条目数 */
  repaired: number;
  warnings: string[];
  errors: string[];
}

/**
 * 导入备份。数据会先经过 schema 校验与逐条清洗，
 * 单个损坏条目只会被丢弃，不会让整个数据库不可用。
 */
export function importAll(raw: unknown): ImportReport {
  const result = validateBackup(raw);
  const applied: string[] = [];
  if (!result.ok) return { applied, repaired: 0, warnings: result.warnings, errors: result.errors };

  const { todos, settings, calendar, schedule, shiftSchedule, notifications } = result.data;
  if (todos) { store.set('todos', todos); applied.push('待办'); }
  if (settings) {
    // 保留当前 schemaVersion，schemaVersion 由迁移阶梯独占管理
    const current = store.get('settings') as Partial<Settings> | undefined;
    store.set('settings', { ...DEFAULT_SETTINGS, ...settings, schemaVersion: current?.schemaVersion ?? BACKUP_VERSION });
    applied.push('设置');
  }
  if (calendar) { store.set('calendar', { ...calendar, parserVersion: calendar.parserVersion ?? 1 }); applied.push('计划表'); }
  if (schedule) { store.set('schedule', { ...DEFAULT_SCHEDULE, ...schedule, type: 'course' }); applied.push('课表'); }
  if (shiftSchedule) { store.set('shiftSchedule', { ...EMPTY_SHIFT, ...shiftSchedule, type: 'shift' }); applied.push('排班表'); }
  if (notifications) { store.set('notifications', notifications.slice(0, 100)); applied.push('提醒记录'); }

  return { applied, repaired: result.repaired, warnings: result.warnings, errors: [] };
}
