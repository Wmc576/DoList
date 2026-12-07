import {
  CATEGORIES,
  type CalendarData,
  type NotificationRecord,
  type ScheduleData,
  type Settings,
  type ShiftData,
  type Todo,
  type Priority,
  type Recurrence,
} from '../shared/types';

/** 当前备份格式版本 —— 与 settings.schemaVersion 保持同步，避免版本号漂移 */
export const BACKUP_VERSION = 12;

const PRIORITIES: Priority[] = ['high', 'normal', 'low'];
const RECURRENCES: Recurrence[] = ['none', 'daily', 'workday', 'weekly', 'monthly', 'everyNDays', 'weekday'];

export interface BackupPayload {
  version?: number;
  todos?: unknown;
  settings?: unknown;
  calendar?: unknown;
  schedule?: unknown;
  shiftSchedule?: unknown;
  notifications?: unknown;
}

export interface ValidationResult {
  ok: boolean;
  /** 校验后的可安全写入数据 */
  data: {
    todos?: Todo[];
    settings?: Partial<Settings>;
    calendar?: CalendarData;
    schedule?: ScheduleData;
    shiftSchedule?: ShiftData;
    notifications?: NotificationRecord[];
  };
  /** 被丢弃或修复的条目数量，用于提示用户 */
  repaired: number;
  /** 致命问题（整体拒绝写入） */
  errors: string[];
  warnings: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function clampDate(v: unknown): string | null {
  const s = str(v).trim();
  if (!DATE_RE.test(s)) return null;
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return null;
  // 拒绝 2026-02-31 这类被 Date 自动进位的假日期
  const [y, m, day] = s.split('-').map(Number);
  if (d.getFullYear() !== y || d.getMonth() + 1 !== m || d.getDate() !== day) return null;
  return s;
}

/** 逐条校验待办，丢弃无法修复的条目而不是让整库崩溃 */
function sanitizeTodos(input: unknown): { list: Todo[]; dropped: number } {
  if (!Array.isArray(input)) return { list: [], dropped: 0 };
  const list: Todo[] = [];
  let dropped = 0;
  const seen = new Set<string>();
  for (const raw of input) {
    if (!isObj(raw)) {
      dropped++;
      continue;
    }
    const title = str(raw.title).trim().slice(0, 500);
    const dueDate = clampDate(raw.dueDate);
    if (!title || !dueDate) {
      dropped++;
      continue;
    }
    let id = str(raw.id).trim() || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    while (seen.has(id)) id = `${id}-${Math.random().toString(36).slice(2, 6)}`;
    seen.add(id);
    const category = CATEGORIES.includes(raw.category as never) ? (raw.category as Todo['category']) : '其他';
    const priority = PRIORITIES.includes(raw.priority as never) ? (raw.priority as Priority) : 'normal';
    const recurrence = RECURRENCES.includes(raw.recurrence as never) ? (raw.recurrence as Recurrence) : undefined;
    const todo: Todo = {
      id,
      title,
      dueDate,
      category,
      priority,
      done: !!raw.done,
      createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    };
    if (raw.pinned === true) todo.pinned = true;
    if (typeof raw.order === 'number' && Number.isFinite(raw.order)) todo.order = raw.order;
    const note = str(raw.note);
    if (note) todo.note = note.slice(0, 4000);
    if (Array.isArray(raw.subtasks)) {
      const subs = raw.subtasks
        .filter(isObj)
        .map((s, i) => ({ id: str(s.id) || `sub-${i}`, title: str(s.title).trim().slice(0, 300), done: !!s.done }))
        .filter((s) => s.title.length > 0);
      if (subs.length) todo.subtasks = subs;
    }
    if (recurrence && recurrence !== 'none') {
      todo.recurrence = recurrence;
      if (typeof raw.recurrenceInterval === 'number' && raw.recurrenceInterval > 0) {
        todo.recurrenceInterval = Math.min(365, Math.round(raw.recurrenceInterval));
      }
      if (typeof raw.recurrenceWeekday === 'number' && raw.recurrenceWeekday >= 0 && raw.recurrenceWeekday <= 6) {
        todo.recurrenceWeekday = Math.round(raw.recurrenceWeekday);
      }
      const end = clampDate(raw.recurrenceEnd);
      if (end) todo.recurrenceEnd = end;
    }
    if (Array.isArray(raw.skipDates)) {
      const dates = raw.skipDates.map(clampDate).filter((v): v is string => !!v);
      if (dates.length) todo.skipDates = dates.slice(-200);
    }
    const lastNotified = clampDate(raw.lastNotified);
    if (lastNotified) todo.lastNotified = lastNotified;
    list.push(todo);
  }
  return { list, dropped };
}

function sanitizeSettings(input: unknown): Partial<Settings> | undefined {
  if (!isObj(input)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    // schemaVersion 永远由本程序决定，不接受外部覆写
    if (key === 'schemaVersion') continue;
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' || value === null) {
      out[key] = value;
    } else if (isObj(value) || Array.isArray(value)) {
      out[key] = value;
    }
  }
  // 已知枚举字段做兜底，避免脏值让 UI 白屏
  if (typeof out.opacity === 'number') out.opacity = Math.min(1, Math.max(0.2, out.opacity));
  if (typeof out.locale === 'string' && !['zh-CN', 'en-US'].includes(out.locale)) out.locale = 'zh-CN';
  return out as Partial<Settings>;
}

function sanitizeCalendar(input: unknown): CalendarData | undefined {
  if (!isObj(input) || !Array.isArray(input.weeks)) return undefined;
  const weeks = input.weeks
    .filter(isObj)
    .map((w, i) => ({
      week: typeof w.week === 'number' && w.week > 0 ? Math.round(w.week) : i + 1,
      startDate: clampDate(w.startDate) || '',
      endDate: clampDate(w.endDate) || '',
      note: str(w.note).slice(0, 2000),
      goal: str(w.goal).slice(0, 2000),
    }))
    .filter((w) => w.startDate && w.endDate);
  if (!weeks.length) return undefined;
  return { name: str(input.name).slice(0, 200) || '我的计划表', weeks, parserVersion: 1 };
}

function sanitizeSchedule(input: unknown): ScheduleData | undefined {
  if (!isObj(input) || !Array.isArray(input.entries)) return undefined;
  const periods = Array.isArray(input.periods) ? input.periods.map((p) => str(p)).filter(Boolean) : [];
  const entries = input.entries
    .filter(isObj)
    .map((e, i) => ({
      id: str(e.id) || `${Date.now()}-${i}`,
      day: Math.min(7, Math.max(1, Math.round(Number(e.day) || 1))),
      period: Math.max(1, Math.round(Number(e.period) || 1)),
      title: str(e.title).slice(0, 200),
      time: str(e.time) || undefined,
      location: str(e.location) || undefined,
      teacher: str(e.teacher) || undefined,
      weeks: str(e.weeks) || undefined,
      note: str(e.note) || undefined,
    }))
    .filter((e) => e.title);
  return { name: str(input.name).slice(0, 200) || '我的课表', type: 'course', periods, entries, parserVersion: 1 };
}

function sanitizeShift(input: unknown): ShiftData | undefined {
  if (!isObj(input) || !Array.isArray(input.entries)) return undefined;
  const members = Array.isArray(input.members)
    ? input.members
        .map((m) => str(m))
        .filter(Boolean)
        .slice(0, 200)
    : [];
  const entries = input.entries
    .filter(isObj)
    .map((e, i) => {
      const date = clampDate(e.date);
      if (!date) return null;
      return {
        id: str(e.id) || `${Date.now()}-${i}`,
        date,
        employee: str(e.employee).slice(0, 100) || '未指派',
        shift: str(e.shift).slice(0, 100) || '班次',
        time: str(e.time) || undefined,
        note: str(e.note) || undefined,
      };
    })
    .filter((e): e is NonNullable<typeof e> => !!e);
  return { name: str(input.name).slice(0, 200) || '我的排班表', type: 'shift', members, entries, parserVersion: 1 };
}

function sanitizeNotifications(input: unknown): NotificationRecord[] | undefined {
  if (!Array.isArray(input)) return undefined;
  return input
    .filter(isObj)
    .map((n, i) => ({
      id: str(n.id) || `${Date.now()}-${i}`,
      title: str(n.title).slice(0, 200),
      body: str(n.body).slice(0, 4000),
      at: typeof n.at === 'number' && Number.isFinite(n.at) ? n.at : Date.now(),
      handled: !!n.handled,
    }))
    .filter((n) => n.title)
    .slice(0, 100);
}

/**
 * 校验备份文件。任何单个条目损坏只丢弃该条，不会让整个库不可用；
 * 只有「完全无法识别的结构」才整体拒绝。
 */
export function validateBackup(input: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObj(input)) {
    return { ok: false, data: {}, repaired: 0, errors: ['备份文件不是有效的 JSON 对象'], warnings };
  }
  const version = typeof input.version === 'number' ? input.version : undefined;
  if (version !== undefined && version > BACKUP_VERSION) {
    warnings.push(`备份由更高版本（v${version}）导出，已尽力兼容，个别设置可能被忽略`);
  }

  let repaired = 0;
  const data: ValidationResult['data'] = {};

  if (input.todos !== undefined) {
    const { list, dropped } = sanitizeTodos(input.todos);
    repaired += dropped;
    data.todos = list;
    if (dropped > 0) warnings.push(`已跳过 ${dropped} 条格式异常的待办`);
  }
  if (input.settings !== undefined) {
    const s = sanitizeSettings(input.settings);
    if (s) data.settings = s;
    else warnings.push('设置数据无效，已保留当前设置');
  }
  if (input.calendar !== undefined) {
    const c = sanitizeCalendar(input.calendar);
    if (c) data.calendar = c;
    else warnings.push('计划表数据无效，已跳过');
  }
  if (input.schedule !== undefined) {
    const s = sanitizeSchedule(input.schedule);
    if (s) data.schedule = s;
    else warnings.push('课表数据无效，已跳过');
  }
  if (input.shiftSchedule !== undefined) {
    const s = sanitizeShift(input.shiftSchedule);
    if (s) data.shiftSchedule = s;
    else warnings.push('排班表数据无效，已跳过');
  }
  if (input.notifications !== undefined) {
    const n = sanitizeNotifications(input.notifications);
    if (n) data.notifications = n;
  }

  const hasPayload = Object.keys(data).length > 0;
  if (!hasPayload) errors.push('备份文件不包含任何可识别的数据段');

  return { ok: errors.length === 0, data, repaired, errors, warnings };
}
