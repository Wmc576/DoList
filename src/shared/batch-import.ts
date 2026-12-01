import type { Category, Priority } from './types';
import { resolveDate } from './date';

export interface BatchTodo {
  title: string;
  dueDate: string;
  category: Category;
  priority: Priority;
}

const CATEGORIES: Category[] = ['教务', '教学', '学生', '个人', '其他'];

/** 解析从 Excel/钉钉粘贴的表格文本（Tab/逗号分隔）或 CSV 文件 */
export function parseBatchText(input: string): BatchTodo[] {
  const lines = input.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const out: BatchTodo[] = [];
  for (const line of lines) {
    const cells = line.split(/\t|,|，/).map(c => c.trim().replace(/^"|"$/g, '')).filter(c => c !== '');
    if (cells.length === 0) continue;
    const joined = cells.join(' ');
    const allDates = cells.map(c => resolveDate(c)).filter(Boolean);
    const dueDate = allDates[0] || resolveDate(joined);
    const titleCell = cells.find(c => c.length > 2 && !resolveDate(c)) || cells[0];
    const catCell = cells.find(c => CATEGORIES.includes(c as Category));
    const priCell = cells.find(c => ['高', '普通', '低', 'high', 'normal', 'low'].includes(c.toLowerCase()));
    const title = titleCell.replace(/(20\d{2}[年\/\-]\d{1,2}[月\/\-]\d{1,2}日?)/g, '').trim() || titleCell;
    if (!title) continue;
    const priority: Priority = /高|high/i.test(priCell || '') ? 'high' : /低|low/i.test(priCell || '') ? 'low' : 'normal';
    out.push({ title, dueDate, category: catCell as Category || '其他', priority });
  }
  return out;
}
