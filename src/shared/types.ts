export type Priority = 'high' | 'normal' | 'low';
export type Category = '工作' | '学习' | '成员' | '个人' | '其他';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export type Recurrence = 'none' | 'daily' | 'workday' | 'weekly' | 'monthly' | 'everyNDays' | 'weekday';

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
  /** everyNDays：间隔天数；weekday：0=周日 … 6=周六 */
  recurrenceInterval?: number;
  recurrenceWeekday?: number;
  /** 重复结束日期（YYYY-MM-DD，含当天）。到期后不再生成新的实例 */
  recurrenceEnd?: string;
  /** 每月重复的锚定日（1-31）。短月自动取月末，但下一次仍回到锚定日 */
  recurrenceAnchorDay?: number;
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

export interface ShiftEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  employee: string;
  shift: string;
  time?: string;
  note?: string;
}

export interface ShiftData {
  name: string;
  type: 'shift';
  members: string[];
  entries: ShiftEntry[];
  rawText?: string;
  sourcePath?: string;
  importedAt?: number;
  parserVersion?: number;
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

export type BackgroundStyle = 'frost' | 'warm' | 'mint' | 'dusk' | 'ocean' | 'rose' | 'night' | 'paper' | 'custom';
export type Density = 'compact' | 'standard';
export type WidgetSize = 'standard' | 'wide';
export type WidgetMode = 'pet' | 'card';
export type Locale = 'zh-CN' | 'en-US';

export interface Settings {
  aiBaseUrl: string;
  aiApiKey: string;
  aiModel: string;
  opacity: number;
  dailyReminderEnabled: boolean;
  /** 每日汇总提醒时间，24 小时制 HH:mm */
  dailyReminderTime: string;
  weeklyReminderEnabled: boolean;
  /** 每周汇总提醒的星期几：0=周日 … 6=周六 */
  weeklyReminderWeekday: number;
  /** 每周汇总提醒时间，24 小时制 HH:mm */
  weeklyReminderTime: string;
  criticalReminderEnabled: boolean;
  /** 临界提醒的生效时间，24 小时制 HH:mm */
  criticalReminderTime: string;
  systemReminderEnabled: boolean;
  soundEnabled: boolean;
  soundVolume: number;
  autoLaunch: boolean;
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
  petSize: number;
  catCoat: string;
  /** 桌面键盘配列：65% / 98% / 104% */
  catLayout: '65' | '104' | '98';
  /** 体型预设，映射到 7paws 的比例参数 */
  catShape: 'default' | 'chubby' | 'slim' | 'kitten' | 'bighead';
  /** 留空则使用内置花色；填写十六进制颜色可覆盖毛色/斑块/眼睛 */
  catFurColor: string;
  catPatchColor: string;
  catEyeColor: string;
  catIdleActions: boolean;
  catSleepMinutes: number;
  catShowKeyboard: boolean;
  catShowMouse: boolean;
  catFollowKeys: boolean;
  /** 通过系统级键盘钩子跟随全局按键（软件未聚焦时也生效） */
  catGlobalKeys: boolean;
  /** 系统级鼠标监听：窗口外移动/点击/滚轮也驱动桌宠 */
  catGlobalMouse: boolean;
  /** 按键时在对应键帽上浮出字符提示 */
  catKeyLabels: boolean;
  catLeftHanded: boolean;
  locale: Locale;
  aiConsent: boolean;
  realtimeCapture: boolean;
  autoCheckUpdate: boolean;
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
  /** 解析来源，便于用户判断可信度 */
  source?: 'ai' | 'local' | 'ocr';
}

export interface ExtractRules {
  categories: Record<string, string[]>;
  highKeywords: string[];
  lowKeywords: string[];
  /** 用户自定义词：机构、部门、负责人、活动名，避免被切错 */
  dictionary: string[];
}

export const DEFAULT_EXTRACT_RULES: ExtractRules = {
  categories: {
    '工作': ['方案', '工作', '会议', '评审', '交付', '汇报', '协作'],
    '学习': ['学习', '课程', '培训', '阅读', '练习', '复盘'],
    '成员': ['成员', '团队', '小组', '协作'],
    '个人': ['培训', '学习', '个人', '请假', '报销'],
  },
  highKeywords: ['重要', '务必', '紧急', '尽快', '立即'],
  lowKeywords: ['可选', '自愿', '有空'],
  dictionary: [],
};

export const DEFAULT_SETTINGS: Settings = {
  aiBaseUrl: 'https://api.openai.com/v1',
  aiApiKey: '',
  aiModel: 'gpt-4o-mini',
  opacity: 0.86,
  dailyReminderEnabled: true,
  dailyReminderTime: '08:00',
  weeklyReminderEnabled: true,
  weeklyReminderWeekday: 1,
  weeklyReminderTime: '08:00',
  criticalReminderEnabled: true,
  criticalReminderTime: '08:00',
  systemReminderEnabled: false,
  soundEnabled: false,
  soundVolume: 0.5,
  autoLaunch: false,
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
  petSize: 132,
  catCoat: 'siamese',
  catLayout: '65',
  catShape: 'default',
  catFurColor: '',
  catPatchColor: '',
  catEyeColor: '',
  catIdleActions: true,
  catSleepMinutes: 10,
  catShowKeyboard: true,
  catShowMouse: true,
  catFollowKeys: true,
  catGlobalKeys: true,
  catGlobalMouse: true,
  catKeyLabels: false,
  catLeftHanded: false,
  locale: 'zh-CN',
  aiConsent: false,
  realtimeCapture: false,
  autoCheckUpdate: true,
  onboarded: false,
  schemaVersion: 12,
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
  { value: 'frost', label: '晴空蓝', hint: '明亮的蓝色，配天空渐变' },
  { value: 'warm', label: '蜜橘橙', hint: '温暖的橘色，配日落渐变' },
  { value: 'mint', label: '薄荷绿', hint: '清爽的绿色，配薄荷渐变' },
  { value: 'dusk', label: '紫藤紫', hint: '饱和的紫色，配暮色渐变' },
  { value: 'ocean', label: '海盐青', hint: '清透的青蓝，配海面渐变' },
  { value: 'rose', label: '莓果粉', hint: '鲜明的粉红，配莓果渐变' },
  { value: 'paper', label: '备课本', hint: '纸张质感，安静不抢眼' },
  { value: 'night', label: '夜读黑', hint: '深色护眼，夜间使用' },
  { value: 'custom', label: '自定义图片', hint: '选择一张图片作为背景' },
];

export const WIDGET_THEMES: BackgroundStyle[] = ['frost', 'warm', 'mint', 'dusk', 'ocean', 'rose', 'paper', 'night'];

export const CAT_COATS = [
  { value: 'tuxedo', label: '奶牛猫' }, { value: 'orange', label: '橘猫' },
  { value: 'tabby', label: '狸花猫' }, { value: 'calico', label: '三花猫' },
  { value: 'siamese', label: '暹罗猫' }, { value: 'black', label: '黑猫' },
  { value: 'white', label: '白猫' }, { value: 'blue', label: '蓝灰猫' },
  { value: 'gray-white', label: '灰白猫' }, { value: 'orange-white', label: '橘白猫' },
  { value: 'tortie', label: '玳瑁猫' }, { value: 'cream', label: '奶油猫' },
  { value: 'silver', label: '银渐层' },
];

export const CAT_LAYOUTS: { value: NonNullable<Settings['catLayout']>; label: string }[] = [
  { value: '65', label: '65% 紧凑键盘' },
  { value: '98', label: '98% 带数字区' },
  { value: '104', label: '104% 全尺寸' },
];

export const CAT_SHAPES: { value: NonNullable<Settings['catShape']>; label: string }[] = [
  { value: 'default', label: '标准' },
  { value: 'kitten', label: '奶猫（大头短身）' },
  { value: 'chubby', label: '圆润' },
  { value: 'slim', label: '纤细' },
  { value: 'bighead', label: '大头' },
];

export const CAT_SHAPE_PARAMS: Record<NonNullable<Settings['catShape']>, Record<string, number>> = {
  default: {},
  kitten: { headSize: 1.18, headW: 1.08, earSize: 1.12, eyeSize: 1.25, bodyW: 0.82, bodyH: 0.86, legThick: 0.78, footSize: 0.85, tailThick: 0.8 },
  chubby: { headSize: 1.08, bodyW: 1.22, bodyH: 1.14, legThick: 1.16, footSize: 1.08, tailThick: 1.12 },
  slim: { headSize: 0.92, headW: 0.9, bodyW: 0.8, bodyH: 1.08, legThick: 0.8, footSize: 0.85, tailThick: 0.78 },
  bighead: { headSize: 1.36, headW: 1.16, headH: 1.12, eyeSize: 1.16, bodyW: 0.9 },
};

export const CATEGORIES: Category[] = ['工作', '学习', '成员', '个人', '其他'];

/** 小窗宽度：主进程算窗口尺寸、渲染进程算卡片宽度，必须同源，避免两边不一致 */
export const WIDGET_WIDTHS: Record<'standard' | 'wide', number> = { standard: 320, wide: 400 };

/** 今天之后多少天算「接下来」，超过的收进「更远」折叠区 */
export const WIDGET_WEEK_HORIZON = 7;

export function daysLeft(dueDate: string, now = new Date()): number {
  const due = new Date(dueDate + 'T00:00:00');
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

/**
 * 到期文案。
 * 关键改动：不再对远期事项喊「还剩 30 天」——那既不紧急也制造焦虑，
 * 改为 8 天以内给天数，超过一周只给相对周次，让「今天/明天」才是视觉重点。
 */
export function formatDueLabel(dueDate: string, now = new Date()): string {
  const d = daysLeft(dueDate, now);
  if (d < 0) return `逾期 ${-d} 天`;
  if (d === 0) return '今天截止';
  if (d === 1) return '明天截止';
  if (d === 2) return '后天截止';
  if (d <= WIDGET_WEEK_HORIZON) return `还剩 ${d} 天`;
  if (d <= 14) return '下周内';
  if (d <= 30) return '本月内';
  return '一个月后';
}
