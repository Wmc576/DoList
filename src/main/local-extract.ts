import type { ExtractedTodo, ExtractRules } from '../shared/types';
import { DEFAULT_EXTRACT_RULES } from '../shared/types';
import { resolveDate } from '../shared/date';
import { parseQuickAdd } from '../shared/nlp';
import { normalizeInputText } from '../shared/text-normalize';

export function parseRules(json?: string): ExtractRules {
  if (!json) return DEFAULT_EXTRACT_RULES;
  try {
    const parsed = JSON.parse(json);
    return {
      categories: parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : DEFAULT_EXTRACT_RULES.categories,
      highKeywords: Array.isArray(parsed.highKeywords) ? parsed.highKeywords : DEFAULT_EXTRACT_RULES.highKeywords,
      lowKeywords: Array.isArray(parsed.lowKeywords) ? parsed.lowKeywords : DEFAULT_EXTRACT_RULES.lowKeywords,
      dictionary: Array.isArray(parsed.dictionary) ? parsed.dictionary.filter((w: unknown) => typeof w === 'string') : [],
    };
  } catch { return DEFAULT_EXTRACT_RULES; }
}

const ENGLISH_CATEGORY_HINTS: Record<string, string[]> = {
  '工作': ['meeting', 'review', 'deliverable', 'report', 'project'],
  '学习': ['course', 'training', 'reading', 'practice'],
  '成员': ['team', 'member', 'group', 'collaboration'],
  '个人': ['personal', 'leave', 'reimbursement'],
};

function categoryOf(line: string, rules: ExtractRules) {
  for (const [cat, words] of Object.entries(rules.categories)) {
    if (words.some(w => line.includes(w))) return cat as ExtractedTodo['category'];
  }
  for (const [cat, words] of Object.entries(ENGLISH_CATEGORY_HINTS)) {
    if (words.some(w => line.toLowerCase().includes(w))) return cat as ExtractedTodo['category'];
  }
  return '其他';
}

/** 一段话里常有多件事，用标点、任务动词与日期短语切成独立事项 */
function splitSentences(text: string): string[] {
  const nextTask = '请|各位|务必|记得|需要|完成|提交|报送|上报|组织|安排|准备|开展|召开|举办|进行|落实|收集|发放|通知|检查|更新|整理|统计|参加|协助|制定|下发|报名|缴费|领取|归还|回复|确认|今天|明天|后天|下?周|星期|下个月|下月|\\d{1,2}月|please|kindly|submit|complete|prepare|organize|check|send|finish|review|update|tomorrow|today';
  const parts = text
    .split(new RegExp(`(?<=[。！？!?；;\\n])|(?<=\\.)\\s+(?=[A-Z])|(?<=[，,])\\s*(?=(?:${nextTask}))`, 'i'))
    .map(p => p.trim()).filter(p => p.length >= 3);
  const merged: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    // “同上，”被切出来时与下一句合并，保留上下文语义
    if (/^(同上|同前|上述事项|前述事项)[，,]?$/.test(part) && parts[i + 1]) {
      merged.push(`${part}${parts[i + 1]}`);
      i++;
    } else merged.push(part);
  }
  return merged;
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/^(请(各位)?(联系人|同学|同事们|大家)?|麻烦|敬请注意|请注意|请务必|务必|记得|需要|要求|请及时|please|kindly|remember to|need to)\s*/gi, '')
    .replace(/^(今天|明天|后天|today|tomorrow)\s*[:：]\s*/gi, '')
    .replace(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{1,2}\s*[:：]\s*/gi, '')
    .replace(/^(于|在)\s*/g, '')
    .replace(/(的)?(通知|安排|工作|事项)$/g, '')
    .replace(/[，,。；;、：:！!？?\s]+$/g, '')
    .trim();
}

export function extractTodosLocally(text: string, rulesJson?: string): ExtractedTodo[] {
  const rules = parseRules(rulesJson);
  const normalized = normalizeInputText(text);
  const sentences = splitSentences(normalized);
  const items: ExtractedTodo[] = [];
  const seen = new Set<string>();
  const now = new Date();
  let lastContext: { dueDate: string; category: ExtractedTodo['category']; priority: ExtractedTodo['priority'] } | null = null;

  for (const sentence of sentences) {
    const inferredDate = resolveDate(sentence, now);
    // “取消 / 暂停”直接修改上一条状态，而不是新增待办
    if (/(取消|暂停|停止)/.test(sentence) && items.length) {
      const prev = items[items.length - 1];
      items[items.length - 1] = {
        ...prev,
        title: `${prev.title}（已取消）`.slice(0, 60),
        dueDate: '',
        lowConfidence: true,
      };
      lastContext = { ...lastContext!, dueDate: '' };
      continue;
    }
    // “延期/改到/提前到”修改上一条，而不是新增一条
    if (/(延期|改到|改至|提前到|提前至|调整到|调整至)/.test(sentence) && inferredDate && items.length) {
      items[items.length - 1] = { ...items[items.length - 1], dueDate: inferredDate, lowConfidence: false };
      lastContext = { ...lastContext!, dueDate: inferredDate };
      continue;
    }

    const parsed = parseQuickAdd(sentence, now);
    let dueDate = parsed.dueDate || inferredDate;
    let category = categoryOf(sentence, rules);
    let priority = rules.highKeywords.some(k => sentence.includes(k)) ? 'high'
      : rules.lowKeywords.some(k => sentence.includes(k)) ? 'low'
        : parsed.priority;

    // “同上 / 上述事项”继承上一事项的日期、分类与优先级
    if (/同上|同前|上述事项|前述事项/.test(sentence) && lastContext) {
      dueDate = dueDate || lastContext.dueDate;
      category = category === '其他' ? lastContext.category : category;
      priority = priority === 'normal' ? lastContext.priority : priority;
    }

    let title = cleanTitle(parsed.title);
    if (/(同上|同前|上述事项|前述事项)/.test(title) && items.length) title = `${items[items.length - 1].title}（同上）`;
    if (title.length < 2) title = cleanTitle(sentence).slice(0, 40);
    for (const word of rules.dictionary) {
      if (word && sentence.includes(word) && !title.includes(word)) title = `${word} ${title}`;
    }
    if (title.length < 2) continue;

    // 去重键加入备注与来源，避免同天同名不同地点/内容被误删
    const note = sentence.length > 60 ? sentence.slice(0, 120) : undefined;
    const key = `${title}|${dueDate}|${note || ''}|local`;
    if (seen.has(key)) continue;
    seen.add(key);

    const confidence = Math.min(0.98,
      0.58 + (dueDate ? 0.26 : 0) + (category !== '其他' ? 0.08 : 0)
      + (title !== sentence ? 0.06 : 0) + (priority !== 'normal' ? 0.05 : 0));
    items.push({
      title: title.slice(0, 60), dueDate, note,
      category, priority, source: 'local',
      confidence, lowConfidence: !dueDate || confidence < 0.72,
    });
    lastContext = { dueDate, category, priority };
    if (items.length >= 12) break;
  }
  return items;
}
