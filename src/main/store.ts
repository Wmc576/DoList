import Store from 'electron-store';
import { safeStorage } from 'electron';
import { DEFAULT_SETTINGS, type CalendarData, type NotificationRecord, type ScheduleData, type Settings, type ShiftData, type Todo } from '../shared/types';
import { DEFAULT_CALENDAR } from '../shared/calendar-data';
import { DEFAULT_SCHEDULE } from '../shared/schedule';

interface StoreSchema {
  todos: Todo[];
  settings: Settings;
  calendar: CalendarData;
  schedule: ScheduleData;
  shiftSchedule: ShiftData;
  notifications: NotificationRecord[];
}

const store = new Store<StoreSchema>({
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
      petStyle: settings.petStyle || 'cat',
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
    version: 5,
  };
}

export function importAll(data: Partial<{ todos: Todo[]; settings: Settings; calendar: CalendarData; schedule: ScheduleData; shiftSchedule: ShiftData; notifications: NotificationRecord[] }>): void {
  if (Array.isArray(data.todos)) store.set('todos', data.todos);
  if (data.settings) store.set('settings', { ...DEFAULT_SETTINGS, ...data.settings, schemaVersion: 12 });
  if (data.calendar && Array.isArray(data.calendar.weeks)) store.set('calendar', { ...data.calendar, parserVersion: data.calendar.parserVersion ?? 1 });
  if (data.schedule && Array.isArray(data.schedule.entries)) store.set('schedule', { ...DEFAULT_SCHEDULE, ...data.schedule, type: 'course', parserVersion: data.schedule.parserVersion ?? 1 });
  if (data.shiftSchedule && Array.isArray(data.shiftSchedule.entries)) store.set('shiftSchedule', { ...EMPTY_SHIFT, ...data.shiftSchedule, type: 'shift', members: data.shiftSchedule.members || [], parserVersion: data.shiftSchedule.parserVersion ?? 1 });
  if (Array.isArray(data.notifications)) store.set('notifications', data.notifications.slice(0, 100));
}
