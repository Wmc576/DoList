import { getCalendar, getTodos, getSettings, saveTodos, saveSettings, saveCalendar, importAll } from './store';
import type { CalendarData, Settings, Todo } from '../shared/types';

export function buildIcs(): string {
  const esc = (s: string) => s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const todos = getTodos().filter(t => t.dueDate);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//校园待办提醒//ZH'];
  for (const t of todos) {
    const day = t.dueDate.replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:${t.id}@school-todo`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      `DTSTART;VALUE=DATE:${day}`, `SUMMARY:${esc(t.title)}`,
      `DESCRIPTION:${esc([t.note || '', `#${t.category}`, t.priority === 'high' ? '高优先级' : ''].filter(Boolean).join(' | '))}`, 'END:VEVENT');
  }
  const cal = getCalendar();
  for (const w of cal.weeks) {
    if (!w.note && !w.goal) continue;
    lines.push('BEGIN:VEVENT', `UID:week-${w.week}@school-todo`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      `DTSTART;VALUE=DATE:${w.startDate.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${w.endDate.replace(/-/g, '')}`,
      `SUMMARY:第${w.week}周 · 校历`, `DESCRIPTION:${esc([w.note, w.goal ? `周目标：${w.goal}` : ''].filter(Boolean).join(' | '))}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function mergeBackup(data: Partial<{ todos: Todo[]; settings: Settings; calendar: CalendarData }>): void {
  const existing = getTodos();
  const ids = new Set(existing.map(t => t.id));
  const merged = [...existing, ...(Array.isArray(data.todos) ? data.todos.filter(t => !ids.has(t.id)) : [])];
  saveTodos(merged);
  if (data.settings) saveSettings({ ...getSettings(), ...data.settings });
  if (data.calendar && Array.isArray(data.calendar.weeks)) saveCalendar(data.calendar);
}

export function replaceBackup(data: Partial<{ todos: Todo[]; settings: Settings; calendar: CalendarData }>): void {
  importAll(data);
}
