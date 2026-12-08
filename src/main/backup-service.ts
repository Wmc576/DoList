import { getCalendar, getTodos, getSettings, saveTodos, saveSettings, saveCalendar, saveSchedule, saveShiftSchedule, importAll, type ImportReport } from './store';
import { validateBackup } from './backup-validation';
import type { Settings, Todo } from '../shared/types';

function icsEscape(s: string): string {
  return s.replace(/([,;\\])/g, '\\$1').replace(/\r?\n/g, '\\n');
}

export function buildIcs(): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const todos = getTodos().filter((t) => t.dueDate);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//校园待办提醒//ZH', 'CALSCALE:GREGORIAN'];
  for (const t of todos) {
    const day = t.dueDate.replace(/-/g, '');
    const desc = [t.note || '', `#${t.category}`, t.priority === 'high' ? '高优先级' : ''].filter(Boolean).join(' | ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${t.id}@todo-reminder`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`,
      `SUMMARY:${icsEscape(t.title)}`,
      `DESCRIPTION:${icsEscape(desc)}`,
      'END:VEVENT',
    );
  }
  const cal = getCalendar();
  for (const w of cal.weeks) {
    if (!w.note && !w.goal) continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:week-${w.week}@todo-reminder`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${w.startDate.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${w.endDate.replace(/-/g, '')}`,
      `SUMMARY:${icsEscape(`第${w.week}周 · 计划表`)}`,
      `DESCRIPTION:${icsEscape([w.note, w.goal ? `周目标：${w.goal}` : ''].filter(Boolean).join(' | '))}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * 合并备份：只追加本地不存在 ID 的待办，设置仅补充缺失字段。
 * 输入必须是已通过 validateBackup 的数据。
 */
export function mergeBackup(data: unknown): ImportReport {
  const result = validateBackup(data);
  if (!result.ok) return { applied: [], repaired: 0, warnings: result.warnings, errors: result.errors };

  const applied: string[] = [];
  const { todos, settings, calendar, schedule, shiftSchedule, notifications } = result.data;

  if (todos) {
    const existing = getTodos();
    const ids = new Set(existing.map((t) => t.id));
    const titles = new Set(existing.map((t) => `${t.title}@${t.dueDate}`));
    const added = todos.filter((t) => !ids.has(t.id) && !titles.has(`${t.title}@${t.dueDate}`));
    if (added.length) {
      saveTodos([...existing, ...added]);
      applied.push(`新增 ${added.length} 条待办`);
    }
  }
  if (settings) {
    saveSettings({ ...getSettings(), ...settings });
    applied.push('设置');
  }
  if (calendar) { saveCalendar(calendar); applied.push('计划表'); }
  if (schedule) { saveSchedule(schedule); applied.push('课表'); }
  if (shiftSchedule) { saveShiftSchedule(shiftSchedule); applied.push('排班表'); }
  if (notifications) applied.push('提醒记录');

  return { applied, repaired: result.repaired, warnings: result.warnings, errors: [] };
}

/** 覆盖导入：整体替换，走同一套校验 */
export function replaceBackup(data: unknown): ImportReport {
  return importAll(data);
}
