import type { CalendarData } from '../shared/types';

export function currentWeekInfo(calendar: CalendarData, now = new Date()) {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const week = calendar.weeks.find(w => today >= w.startDate && today <= w.endDate);
  if (week) return { week, inSemester: true };
  const first = calendar.weeks[0];
  if (first && today < first.startDate) return { week: first, inSemester: false, message: '学期尚未开始' };
  const last = calendar.weeks[calendar.weeks.length - 1];
  return { week: last, inSemester: false, message: '学期已结束' };
}

// 从计划表文本解析周次 (供 AI 解析失败时的兜底参考，保留接口)
export function weekDays(week: { startDate: string }): string[] {
  const start = new Date(week.startDate + 'T00:00:00');
  const days: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  return days;
}
