import { execFile } from 'child_process';
import { app, Notification } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { getSettings, getTodos, getCalendar, saveTodos } from './store';
import { currentWeekInfo } from './calendar-service';
import { daysLeft } from '../shared/types';

const TASK_DAILY = '智序-每日汇总';
const TASK_WEEKLY = '智序-每周汇总';
const TASK_CRITICAL = '智序-临界提醒';
/** 改名前的计划任务名：注册前先删干净，避免新旧两套任务重复弹提醒 */
const LEGACY_TASKS = [
  '校园待办提醒-每日汇总', '校园待办提醒-每周汇总', '校园待办提醒-临界提醒',
  '待办提醒-每日汇总', '待办提醒-每周汇总', '待办提醒-临界提醒',
];

function pendingFile(): string {
  return path.join(app.getPath('userData'), 'background-notified.json');
}

export function consumeBackgroundNotifications(): void {
  const file = pendingFile();
  if (!fs.existsSync(file)) return;
  try {
    const dates = JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, string>;
    const list = getTodos();
    let changed = false;
    list.forEach(t => {
      const d = dates[t.id];
      if (d && t.lastNotified !== d) { t.lastNotified = d; changed = true; }
    });
    if (changed) saveTodos(list);
  } catch { /* ignore */ }
  fs.unlinkSync(file);
}

function run(args: string[]): Promise<string> {
  return new Promise(resolve => {
    execFile('schtasks.exe', args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve(err ? `ERR:${stderr || err.message}` : stdout || 'OK');
    });
  });
}

function taskCommand(name: string, schedule: string, time: string, extra: string): string[] {
  const action = `"${process.execPath}" --system-reminder ${extra}`;
  return ['/Create', '/TN', name, '/TR', action, '/SC', schedule, '/ST', time, extra === 'weekly' ? '/D' : '', extra === 'weekly' ? 'MON' : '', '/F'].filter(Boolean);
}

export async function registerSystemReminders(): Promise<{ ok: boolean; message: string }> {
  const s = getSettings();
  if (!s.systemReminderEnabled) return { ok: true, message: '系统提醒未启用' };
  for (const legacy of LEGACY_TASKS) await run(['/Delete', '/TN', legacy, '/F']);
  const msgs: string[] = [];
  msgs.push(await run(taskCommand(TASK_DAILY, 'DAILY', s.dailyReminderTime || '08:00', 'daily')));
  msgs.push(await run(taskCommand(TASK_WEEKLY, 'WEEKLY', s.dailyReminderTime || '08:00', 'weekly')));
  msgs.push(await run(['/Create', '/TN', TASK_CRITICAL, '/TR', `"${process.execPath}" --system-reminder critical`, '/SC', 'HOURLY', '/F']));
  const failed = msgs.some(m => m.startsWith('ERR:'));
  return { ok: !failed, message: failed ? msgs.filter(m => m.startsWith('ERR:')).join('; ') : '系统计划任务已注册' };
}

export async function unregisterSystemReminders(): Promise<void> {
  await run(['/Delete', '/TN', TASK_DAILY, '/F']);
  await run(['/Delete', '/TN', TASK_WEEKLY, '/F']);
  await run(['/Delete', '/TN', TASK_CRITICAL, '/F']);
  for (const legacy of LEGACY_TASKS) await run(['/Delete', '/TN', legacy, '/F']);
}

/** 由 --system-reminder 参数触发：无窗口模式下发送一次通知并退出 */
export function runBackgroundReminder(kind: string) {
  const now = new Date();
  const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todos = getTodos().filter(t => !t.done);
  let title = '智序';
  let body = '';
  if (kind === 'daily') {
    const list = todos.filter(t => t.dueDate === dateKey || (t.dueDate && daysLeft(t.dueDate, now) <= 1));
    title = '今日待办'; body = list.length ? list.map(t => `· ${t.title}`).join('\n') : '今天没有待办，轻松一下！';
  } else if (kind === 'weekly') {
    const info = currentWeekInfo(getCalendar(), now);
    const list = todos.filter(t => t.dueDate >= info.week.startDate && t.dueDate <= info.week.endDate);
    title = `本周工作安排 · 第${info.week.week}周`; body = list.length ? list.map(t => `· ${t.title}`).join('\n') : '本周暂无待办';
  } else if (kind === 'critical') {
    const list = todos.filter(t => t.dueDate && daysLeft(t.dueDate, now) <= 1 && t.lastNotified !== dateKey);
    if (!list.length) return;
    title = '临界提醒'; body = list.map(t => `· ${t.title}（${t.dueDate === dateKey ? '今天截止' : '明天截止'}）`).join('\n');
    const pending: Record<string, string> = {};
    list.forEach(t => { pending[t.id] = dateKey; });
    fs.mkdirSync(path.dirname(pendingFile()), { recursive: true });
    fs.writeFileSync(pendingFile(), JSON.stringify(pending), 'utf-8');
  }
  if (Notification.isSupported()) new Notification({ title, body }).show();
}
