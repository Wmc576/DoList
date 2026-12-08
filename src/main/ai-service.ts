import type { ExtractedTodo, Settings, CalendarData } from '../shared/types';
import { localToday } from '../shared/date';
import { normalizeInputText } from '../shared/text-normalize';

function cleanJson(text: string): string {
  return text.replace(/```json/gi, '').replace(/```/g, '').trim();
}

const CATEGORIES = ['工作', '学习', '成员', '个人', '其他'];
const PRIORITIES = ['high', 'normal', 'low'];

/** 字段级校验：AI 返回结构不符合约定时直接拒绝，交给调用方降级 */
export function validateExtractedTodos(parsed: unknown): { items: ExtractedTodo[]; warnings: string[] } {
  const warnings: string[] = [];
  if (!Array.isArray(parsed)) throw new Error('AI 返回格式异常：不是数组');
  const items: ExtractedTodo[] = [];
  parsed.forEach((raw: any, index: number) => {
    const title = String(raw?.title || '').trim();
    if (!title) { warnings.push(`第 ${index + 1} 条缺少标题`); return; }
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(raw?.dueDate || '') ? raw.dueDate : '';
    if (!dueDate) warnings.push(`第 ${index + 1} 条缺少有效日期`);
    const category = CATEGORIES.includes(raw?.category) ? raw.category : '其他';
    if (category === '其他' && raw?.category) warnings.push(`第 ${index + 1} 条分类被归一化`);
    const priority = PRIORITIES.includes(raw?.priority) ? raw.priority : 'normal';
    items.push({
      title: title.slice(0, 60), dueDate, category, priority,
      source: 'ai',
      confidence: Math.min(0.92, 0.7 + (dueDate ? 0.15 : 0) + (category !== '其他' ? 0.05 : 0)),
      lowConfidence: !dueDate,
    });
  });
  return { items, warnings };
}

async function callAI(settings: Settings, messages: any[], timeoutMs = 15000, retries = 1): Promise<string> {
  if (!settings.aiApiKey) throw new Error('尚未配置 AI 密钥，请在设置中填写');
  let lastError: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`${settings.aiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.aiApiKey}`,
        },
        body: JSON.stringify({ model: settings.aiModel, messages, temperature: 0.2 }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const body = await resp.text();
        throw new Error(`AI 服务调用失败 (${resp.status}): ${body.slice(0, 200)}`);
      }
      const data = await resp.json();
      return data.choices?.[0]?.message?.content || '';
    } catch (e: any) {
      lastError = e;
      const retryable = e?.name === 'AbortError' || /5\d\d|timeout|network/i.test(String(e?.message || e));
      if (!retryable || attempt === retries) break;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error('AI 服务调用失败');
}

/**
 * 设置页「测试连接」：发一次最小请求验证地址、密钥、模型是否真的可用。
 * 只回报可读结论与耗时，不回传任何正文，避免把用户内容写进日志。
 */
export async function testConnection(settings: Settings): Promise<{ ok: boolean; message: string; latencyMs?: number }> {
  const baseUrl = (settings.aiBaseUrl || '').trim();
  const key = (settings.aiApiKey || '').trim();
  const model = (settings.aiModel || '').trim();
  if (!baseUrl) return { ok: false, message: '请先填写 API 地址' };
  if (!/^https?:\/\//i.test(baseUrl)) return { ok: false, message: 'API 地址需以 http:// 或 https:// 开头' };
  if (!key) return { ok: false, message: '请先填写 API 密钥' };
  if (!model) return { ok: false, message: '请先填写模型名称' };
  const startedAt = Date.now();
  try {
    const text = await callAI(settings, [{ role: 'user', content: '回复"ok"两个字符即可。' }], 12000, 0);
    const latencyMs = Date.now() - startedAt;
    return { ok: true, message: '连接正常 · ' + model + ' · ' + latencyMs + 'ms' + (text.trim() ? '' : '（返回为空，模型可用但响应异常）'), latencyMs };
  } catch (e: any) {
    const latencyMs = Date.now() - startedAt;
    const raw = String(e?.message || e || '');
    let hint = raw;
    if (/401|unauthorized|invalid.*key/i.test(raw)) hint = '密钥无效或已过期（401）';
    else if (/404/.test(raw)) hint = '接口地址或模型名称不存在（404），请确认地址末尾为 /v1';
    else if (/403/.test(raw)) hint = '没有访问权限（403），可能未开通该模型';
    else if (/429/.test(raw)) hint = '请求过于频繁或额度不足（429）';
    else if (/AbortError|timeout/i.test(raw)) hint = '连接超时，请检查网络或代理';
    else if (/ENOTFOUND|ECONNREFUSED|fetch failed/i.test(raw)) hint = '无法连接该地址，请检查网络或地址拼写';
    return { ok: false, message: hint, latencyMs };
  }
}

/** 配置 AI 后直接用视觉模型转写图片文字，提升截图识别准确率 */
export async function recognizeImageText(settings: Settings, imageBase64: string): Promise<string> {
  if (!settings.aiApiKey || !settings.aiConsent) throw new Error('AI 未启用');
  const result = await callAI(settings, [{
    role: 'user',
    content: [
      { type: 'text', text: '请原样转写图片中的全部文字，保留换行与标点；不要解释、不要总结，只输出文字。' },
      { type: 'image_url', image_url: { url: imageBase64 } },
    ],
  }]);
  return result.trim();
}

export function chunkText(text: string, max = 8000): string[] {
  const normalized = normalizeInputText(text);
  if (normalized.length <= max) return normalized ? [normalized] : [];
  const chunks: string[] = [];
  let current = '';
  for (const piece of normalized.split(/(?<=[。！？!?\n])/)) {
    if (current.length + piece.length > max && current) { chunks.push(current); current = ''; }
    current += piece;
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function extractTodos(
  settings: Settings,
  text: string,
  imageBase64?: string,
  onProgress?: (done: number, total: number) => void,
): Promise<ExtractedTodo[]> {
  const today = localToday();
  const chunks = imageBase64 ? [normalizeInputText(text)] : chunkText(text);
  if (!chunks.length) throw new Error('没有可识别的文字');
  const all: ExtractedTodo[] = [];
  const instruction = '请以 JSON 数组返回，每个元素格式：{"title":"事项标题","dueDate":"YYYY-MM-DD","category":"工作|学习|成员|个人|其他","priority":"high|normal|low"}。将相对时间（如下周一、月底）换算成具体日期。只返回 JSON，不要其他文字。若无法判断截止时间，dueDate 用空字符串。';

  for (let i = 0; i < chunks.length; i++) {
    const content: any[] = [];
    if (chunks[i]) content.push({ type: 'text', text: `今天是 ${today}。请从下面的工作通知内容中提取所有待办事项。\n\n通知内容：\n${chunks[i]}` });
    if (i === 0 && imageBase64) content.push({ type: 'image_url', image_url: { url: imageBase64 } });
    content.push({ type: 'text', text: instruction });
    const result = await callAI(settings, [{ role: 'user', content }]);
    const { items } = validateExtractedTodos(JSON.parse(cleanJson(result)));
    all.push(...items);
    onProgress?.(i + 1, chunks.length);
  }
  if (!all.length) throw new Error('AI 未返回有效事项');
  return all;
}

export async function parseCalendar(settings: Settings, text: string): Promise<CalendarData> {
  const normalized = normalizeInputText(text).slice(0, 12000);
  const result = await callAI(settings, [
    {
      role: 'user',
      content: `请从以下计划表文本中解析出周次信息。返回 JSON：{"name":"计划表名称","weeks":[{"week":1,"startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","note":"该周备注"}]}。一周从周日到周六。只返回 JSON。\n\n计划表文本：\n${normalized}`,
    },
  ]);
  const parsed = JSON.parse(cleanJson(result));
  if (!Array.isArray(parsed.weeks) || parsed.weeks.length === 0) throw new Error('未能从计划表中解析出周次');
  return {
    name: String(parsed.name || '导入的计划表'),
    weeks: parsed.weeks.map((w: any) => ({
      week: Number(w.week),
      startDate: String(w.startDate),
      endDate: String(w.endDate),
      note: String(w.note || ''),
    })).filter((w: any) => /^\d{4}-\d{2}-\d{2}$/.test(w.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(w.endDate)),
  };
}
