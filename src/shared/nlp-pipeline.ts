import type { ExtractedTodo } from './types';
import { normalizeInputText } from './text-normalize';
import { extractTodosLocally } from '../main/local-extract';

export interface ParseMeta {
  normalized: string;
  source: 'local';
  sentenceCount: number;
}

/** 统一 NLP 管线入口：归一化 → 本地抽取 → 元信息 */
export function parseTodosPipeline(text: string, rulesJson?: string, now?: Date): { items: ExtractedTodo[]; meta: ParseMeta } {
  const normalized = normalizeInputText(text);
  const items = extractTodosLocally(normalized, rulesJson, now);
  return {
    items,
    meta: {
      normalized,
      source: 'local',
      sentenceCount: items.length,
    },
  };
}

/** AI 与本地结果融合：同标题同日期合并，冲突时以 AI 为主并保留本地备注 */
export function fuseTodos(ai: ExtractedTodo[], local: ExtractedTodo[]): ExtractedTodo[] {
  const out = new Map<string, ExtractedTodo>();
  for (const item of local) out.set(`${item.title}|${item.dueDate}`, item);
  for (const item of ai) {
    const key = `${item.title}|${item.dueDate}`;
    const prev = out.get(key);
    out.set(key, prev ? { ...prev, ...item, note: prev.note || item.note, source: 'ai' } : item);
  }
  return [...out.values()];
}
