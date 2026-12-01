import type { ExtractedTodo, ExtractRules } from '../shared/types';
import { DEFAULT_EXTRACT_RULES } from '../shared/types';
import { resolveDate } from '../shared/date';

export function parseRules(json?: string): ExtractRules {
  if (!json) return DEFAULT_EXTRACT_RULES;
  try {
    const parsed = JSON.parse(json);
    return {
      categories: parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : DEFAULT_EXTRACT_RULES.categories,
      highKeywords: Array.isArray(parsed.highKeywords) ? parsed.highKeywords : DEFAULT_EXTRACT_RULES.highKeywords,
      lowKeywords: Array.isArray(parsed.lowKeywords) ? parsed.lowKeywords : DEFAULT_EXTRACT_RULES.lowKeywords,
    };
  } catch { return DEFAULT_EXTRACT_RULES; }
}

function categoryOf(line: string, rules: ExtractRules) {
  for (const [cat, words] of Object.entries(rules.categories)) {
    if (words.some(w => line.includes(w))) return cat as ExtractedTodo['category'];
  }
  return '其他';
}

export function extractTodosLocally(text: string, rulesJson?: string): ExtractedTodo[] {
  const rules = parseRules(rulesJson);
  const lines = text
    .replace(/(?<=[\u4e00-\u9fa5，,；;。])(下[周星期][一二三四五六日天]|今天|明天|后天)/g, '\n$1')
    .split(/[\n\r；;。]+/).map(l => l.trim()).filter(l => l.length >= 3);
  const items: ExtractedTodo[] = [];
  for (const line of lines) {
    const dueDate = resolveDate(line);
    let title = line
      .replace(/请(各位)?(老师|同学)?/g, '')
      .replace(/(于|在)?\s*(20\d{2}\s*[年\/\-]\s*)?\d{1,2}\s*[月\/\-]\s*\d{1,2}\s*日?(前|之前)?/g, '')
      .replace(/(下?[周星期][一二三四五六日天])(前|之前)?/g, '')
      .replace(/(今天|明天|后天|月底|月末)(前|之前)?/g, '')
      .replace(/[，,。；;：:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (title.length < 2) title = line.slice(0, 30);
    const priority = rules.highKeywords.some(k => line.includes(k)) ? 'high'
      : rules.lowKeywords.some(k => line.includes(k)) ? 'low' : 'normal';
    const confidence = Math.min(0.98, 0.55 + (dueDate ? 0.25 : 0) + (title.length >= 6 ? 0.1 : 0) + (title !== line ? 0.08 : 0));
    items.push({
      title: title.slice(0, 60), dueDate,
      note: line.length > 60 ? line.slice(0, 120) : undefined,
      category: categoryOf(line, rules), priority,
      confidence, lowConfidence: !dueDate || confidence < 0.7,
    });
    if (items.length >= 12) break;
  }
  return items;
}
