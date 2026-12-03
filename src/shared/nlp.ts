import type { Category, Priority } from './types';
import { resolveDate } from './date';

export interface ParsedQuickAdd {
  title: string;
  dueDate: string;
  category: Category;
  priority: Priority;
  note?: string;
}

export function parseQuickAdd(input: string, now = new Date()): ParsedQuickAdd {
  let text = input.trim();
  let category: Category = '其他';
  let priority: Priority = 'normal';

  const catMatch = text.match(/#([^\s#!]+)/);
  if (catMatch) {
    const c = catMatch[1];
    const valid: Category[] = ['工作', '学习', '成员', '个人', '其他'];
    category = valid.includes(c as Category) ? c as Category : '其他';
    text = text.replace(catMatch[0], ' ');
  }
  if (/!高|！高/.test(text)) { priority = 'high'; text = text.replace(/!高|！高/g, ' '); }
  else if (/!低|！低/.test(text)) { priority = 'low'; text = text.replace(/!低|！低/g, ' '); }

  const timeMatch = text.match(/(上午|下午|晚上|中午|\d{1,2}[:：]\d{2})/);
  const note = timeMatch ? timeMatch[1] : undefined;
  const dueDate = resolveDate(text, now);
  const title = text
    .replace(/(20\d{2}\s*[年\/\-]\s*)?\d{1,2}\s*[月\/\-]\s*\d{1,2}\s*日?(前|之前)?/g, ' ')
    .replace(/(下?[周星期][一二三四五六日天]|今天|明天|后天|月底|月末)(前|之前)?/g, ' ')
    .replace(/(上午|下午|晚上|中午|\d{1,2}[:：]\d{2})/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || input.trim();

  return { title, dueDate, category, priority, note };
}
