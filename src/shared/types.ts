export type Priority = 'high' | 'normal' | 'low';
export type Category = '教务' | '教学' | '学生' | '个人' | '其他';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export type Recurrence = 'none' | 'daily' | 'workday' | 'weekly' | 'monthly';

export interface Todo {
  id: string;
  title: string;
  dueDate: string;
  category: Category;
  priority: Priority;
  done: boolean;
  createdAt: number;
  pinned?: boolean;
  order?: number;
  note?: string;
  subtasks?: Subtask[];
  recurrence?: Recurrence;
  recurrenceEnd?: string;
  skipDates?: string[];
  lastNotified?: string;
}

export interface CalendarWeek {
  week: number;
  startDate: string;
  endDate: string;
  note: string;
  goal?: string;
}

export interface CalendarData {
  name: string;
  weeks: CalendarWeek[];
  parserVersion?: number;
  rawText?: string;
  manualEdited?: boolean;
}

export interface NotificationRecord {
  id: string;
  title: string;
  body: string;
  at: number;
  handled: boolean;
}

export type ScheduleType = 'course' | 'shift';

export interface ScheduleEntry {
  id: string;
  day: number; // 1=周一 ... 7=周日
  period: number;
  title: string;
  time?: string;
  location?: string;
  teacher?: string;
  weeks?: string;
  note?: string;
}

export interface ScheduleData {
  name: string;
  type: ScheduleType;
  periods: string[];
  entries: ScheduleEntry[];
  rawText?: string;
  sourcePath?: string;
  importedAt?: number;
  parserVersion?: number;
}

export type BackgroundStyle = 'frost' | 'warm' | 'mint' | 'dusk' | 'ocean' | 'rose' | 'night' | 'custom';
export type Density = 'compact' | 'standard';
export type WidgetSize = 'standard' | 'wide';
export type WidgetMode = 'pet' | 'card';
export type PetStyle = 'cat' | 'glass';
export type Locale = 'zh-CN' | 'en-US';

export interface Settings {
  aiBaseUrl: string;
  aiApiKey: string;
  aiModel: string;
  opacity: number;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string;
  weeklyReminderEnabled: boolean;
  criticalReminderEnabled: boolean;
  systemReminderEnabled: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  autoLaunch: boolean;
  calendarPath: string | null;
  screenshotHotkey: string;
  widgetPosition: { x: number; y: number } | null;
  panelBounds: { x: number; y: number; width: number; height: number } | null;
  backgroundStyle: BackgroundStyle;
  backgroundImage: string;
  repeatReminderEnabled: boolean;
  repeatIntervalMinutes: number;
  popupReminderEnabled: boolean;
  density: Density;
  widgetSize: WidgetSize;
  widgetMode: WidgetMode;
  petStyle: PetStyle;
  locale: Locale;
  aiConsent: boolean;
  realtimeCapture: boolean;
  autoCheckUpdate: boolean;
  edgeSnap: boolean;
  onboarded: boolean;
  schemaVersion: number;
  updateUrl: string;
  telemetryEnabled: boolean;
  telemetryEndpoint: string;
  extractRulesJson: string;
}

export interface ExtractedTodo {
  title: string;
  dueDate: string;
  category: Category;
  priority: Priority;
  note?: string;
  confidence?: number;
  lowConfidence?: boolean;
}

export interface ExtractRules {
  categories: Record<string, string[]>;
  highKeywords: string[];
  lowKeywords: string[];
}

export const DEFAULT_EXTRACT_RULES: ExtractRules = {
  categories: {
    '教务': ['教案', '教务', '考试', '监考', '成绩', '教研', '排课'],
    '教学': ['上课', '课程', '实训', '听课', '评课'],
    '学生': ['学生', '班级', '家长', '德育', '班主任'],
    '个人': ['培训', '学习', '个人', '请假', '报销'],
  },
  highKeywords: ['重要', '务必', '紧急', '尽快', '立即'],
  lowKeywords: ['可选', '自愿', '有空'],
};

export const DEFAULT_SETTINGS: Settings = {
  aiBaseUrl: 'https://api.openai.com/v1',
  aiApiKey: '',
  aiModel: 'gpt-4o-mini',
  opacity: 0.86,
  dailyReminderEnabled: true,
  dailyReminderTime: '08:00',
  weeklyReminderEnabled: true,
  criticalReminderEnabled: true,
  systemReminderEnabled: false,
  soundEnabled: false,
  soundVolume: 0.5,
  autoLaunch: false,
  calendarPath: null,
  screenshotHotkey: 'Alt+A',
  widgetPosition: null,
  panelBounds: null,
  backgroundStyle: 'frost',
  backgroundImage: '',
  repeatReminderEnabled: false,
  repeatIntervalMinutes: 10,
  popupReminderEnabled: true,
  density: 'standard',
  widgetSize: 'standard',
  widgetMode: 'pet',
  petStyle: 'cat',
  locale: 'zh-CN',
  aiConsent: false,
  realtimeCapture: false,
  autoCheckUpdate: true,
  edgeSnap: true,
  onboarded: false,
  schemaVersion: 5,
  updateUrl: '',
  telemetryEnabled: false,
  telemetryEndpoint: '',
  extractRulesJson: JSON.stringify(DEFAULT_EXTRACT_RULES),
};

export const SCREENSHOT_HOTKEYS = [
  { value: 'Alt+A', label: 'Alt + A（默认）' },
  { value: 'Control+A', label: 'Ctrl + A（常用）' },
  { value: 'Control+Shift+A', label: 'Ctrl + Shift + A（推荐）' },
];

export const BACKGROUND_STYLES: { value: BackgroundStyle; label: string; hint: string }[] = [
  { value: 'frost', label: '晨雾蓝', hint: '清爽通透的默认风格' },
  { value: 'warm', label: '暖阳橙', hint: '温暖柔和的橙色调' },
  { value: 'mint', label: '薄荷绿', hint: '清新护眼的绿色调' },
  { value: 'dusk', label: '暮色紫', hint: '沉静优雅的紫色调' },
  { value: 'ocean', label: '深海青', hint: '沉稳清晰的青蓝色调' },
  { value: 'rose', label: '浅樱粉', hint: '柔和淡雅的粉色调' },
  { value: 'night', label: '夜读黑', hint: '深色护眼，夜间使用' },
  { value: 'custom', label: '自定义图片', hint: '选择一张图片作为背景' },
];

export const WIDGET_THEMES: BackgroundStyle[] = ['frost', 'warm', 'mint', 'dusk', 'ocean', 'rose', 'night'];

export const CATEGORIES: Category[] = ['教务', '教学', '学生', '个人', '其他'];

export function daysLeft(dueDate: string, now = new Date()): number {
  const due = new Date(dueDate + 'T00:00:00');
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

export function formatDueLabel(dueDate: string, now = new Date()): string {
  const d = daysLeft(dueDate, now);
  if (d < 0) return `逾期 ${-d} 天`;
  if (d === 0) return '今天截止';
  if (d === 1) return '明天截止';
  return `还剩 ${d} 天`;
}
