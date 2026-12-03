import type { Recurrence } from './types';

export interface RecurrenceOptions {
  interval?: number;
  weekday?: number;
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function nextDueDate(
  due: string,
  recurrence: Recurrence,
  skipDates: string[] = [],
  options: RecurrenceOptions = {},
): string {
  const d = new Date(due + 'T00:00:00');
  const step = () => {
    if (recurrence === 'daily') d.setDate(d.getDate() + 1);
    else if (recurrence === 'workday') {
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
    } else if (recurrence === 'weekly') d.setDate(d.getDate() + 7);
    else if (recurrence === 'monthly') d.setMonth(d.getMonth() + 1);
    else if (recurrence === 'everyNDays') d.setDate(d.getDate() + Math.max(1, Math.round(options.interval || 2)));
    else if (recurrence === 'weekday') {
      const target = Math.max(0, Math.min(6, Math.round(options.weekday ?? 1)));
      do { d.setDate(d.getDate() + 1); } while (d.getDay() !== target);
    }
  };
  do { step(); } while (skipDates.includes(iso(d)));
  return iso(d);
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
