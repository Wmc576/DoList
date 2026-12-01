import type { Recurrence } from './types';

export function nextDueDate(due: string, recurrence: Recurrence, skipDates: string[] = []): string {
  const d = new Date(due + 'T00:00:00');
  do {
    if (recurrence === 'daily') d.setDate(d.getDate() + 1);
    else if (recurrence === 'workday') {
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
    }
    else if (recurrence === 'weekly') d.setDate(d.getDate() + 7);
    else if (recurrence === 'monthly') d.setMonth(d.getMonth() + 1);
    else break;
  } while (skipDates.includes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function recurrenceLabel(r?: Recurrence): string {
  return r === 'daily' ? '每天' : r === 'workday' ? '工作日' : r === 'weekly' ? '每周' : r === 'monthly' ? '每月' : '';
}
