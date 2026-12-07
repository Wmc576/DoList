import type { Recurrence } from './types';

export interface RecurrenceOptions {
  interval?: number;
  weekday?: number;
  /** 重复结束日期（YYYY-MM-DD，含当天）。超过该日期不再生成下一项 */
  endDate?: string;
  /** 锚定日：每月重复时固定使用该日（1-31），缺省时从 due 推断 */
  anchorDay?: number;
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return null;
  const [y, m, day] = value.split('-').map(Number);
  if (d.getFullYear() !== y || d.getMonth() + 1 !== m || d.getDate() !== day) return null;
  return d;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * 每月重复：按锚定日推进，遇到短月自动 clamp 到月末，
 * 并且**下一次仍按锚定日计算**，不会像 setMonth 那样一路滑到 3 号。
 */
function addMonthAnchored(current: Date, anchorDay: number): Date {
  const year = current.getFullYear();
  const month = current.getMonth() + 1;
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = month % 12;
  const day = Math.min(anchorDay, daysInMonth(targetYear, targetMonth));
  return new Date(targetYear, targetMonth, day);
}

/**
 * 计算下一次重复日期。
 * - 支持跳过列表（skipDates）
 * - 支持 recurrenceEnd 截止（超过则返回空串表示不再重复）
 * - 每月重复使用锚定日算法，1/31 → 2/28 → 3/31，不会跳月
 */
export function nextDueDate(
  due: string,
  recurrence: Recurrence,
  skipDates: string[] = [],
  options: RecurrenceOptions = {},
): string {
  const base = parseDate(due);
  if (!base) return '';
  if (recurrence === 'none') return '';

  const end = options.endDate ? parseDate(options.endDate) : null;
  const anchorDay = options.anchorDay ?? base.getDate();
  const d = new Date(base.getTime());
  const skip = new Set(skipDates);

  // 最多向前推 5 年，防御 interval 异常导致的死循环
  for (let guard = 0; guard < 366 * 5; guard++) {
    if (recurrence === 'daily') d.setDate(d.getDate() + 1);
    else if (recurrence === 'workday') {
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
    } else if (recurrence === 'weekly') d.setDate(d.getDate() + 7);
    else if (recurrence === 'monthly') {
      const next = addMonthAnchored(d, anchorDay);
      d.setTime(next.getTime());
    } else if (recurrence === 'everyNDays') {
      d.setDate(d.getDate() + Math.max(1, Math.round(options.interval || 2)));
    } else if (recurrence === 'weekday') {
      const target = Math.max(0, Math.min(6, Math.round(options.weekday ?? 1)));
      do { d.setDate(d.getDate() + 1); } while (d.getDay() !== target);
    } else {
      return '';
    }
    if (end && d.getTime() > end.getTime()) return '';
    if (!skip.has(iso(d))) return iso(d);
  }
  return '';
}

/** 是否已超过重复结束日期 */
export function isRecurrenceExpired(due: string, endDate?: string): boolean {
  if (!endDate) return false;
  const end = parseDate(endDate);
  const cur = parseDate(due);
  if (!end || !cur) return false;
  return cur.getTime() > end.getTime();
}

export function recurrenceLabel(r?: Recurrence, options: RecurrenceOptions = {}): string {
  if (r === 'daily') return '每天';
  if (r === 'workday') return '工作日';
  if (r === 'weekly') return '每周';
  if (r === 'monthly') return '每月';
  if (r === 'everyNDays') return `每 ${Math.max(1, Math.round(options.interval || 2))} 天`;
  if (r === 'weekday') return `每周${['日', '一', '二', '三', '四', '五', '六'][Math.max(0, Math.min(6, Math.round(options.weekday ?? 1)))]}`;
  return '';
}
