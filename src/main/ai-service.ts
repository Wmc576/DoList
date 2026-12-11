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

/**
 * 部分模型不接受 temperature 参数（如使用确定性贪心解码的模型会直接返回 400，
 * 提示 "omit temperature or set temperature=0"；推理模型同理）。
 * 命中的「地址+模型」组合在本次进程内记住，后续请求不再带该参数，避免每次都多打一次。
 */
const noTemperatureModels = new Set<string>();

function modelKey(settings: Settings): string {
  return `${(settings.aiBaseUrl || '').trim()}|${(settings.aiModel || '').trim()}`;
}

/** 是否为「不支持 temperature」的 4xx：只有明确点名该参数的才降级重试，避免掩盖真实错误 */
export function isTemperatureRejected(status: number, body: string): boolean {
  if (status !== 400 && status !== 422) return false;
  return /temperature/i.test(body);
}

/** 构造请求体；是否携带 temperature 可切换，便于对不支持的模型降级重试 */
export function buildChatBody(settings: Settings, messages: unknown[], withTemperature: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = { model: settings.aiModel, messages };
  if (withTemperature) body.temperature = 0.2;
  return body;
}

/** 把服务端返回的 JSON/纯文本错误压成一句可读的话，避免整段 JSON 糊在界面上 */
function describeAiError(status: number, body: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(body);
    const raw = parsed?.error?.message ?? parsed?.message ?? parsed?.error ?? parsed?.msg ?? '';
    detail = typeof raw === 'string' ? raw : JSON.stringify(raw);
  } catch {
    detail = body;
  }
  detail = String(detail || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const prefix = `AI 服务返回 ${status}`;
  if (status === 401) return `${prefix}：密钥无效或已过期${detail ? '（' + detail + '）' : ''}`;
  if (status === 403) return `${prefix}：没有访问权限，可能未开通该模型${detail ? '（' + detail + '）' : ''}`;
  if (status === 404) return `${prefix}：接口地址或模型名称不存在，请确认地址末尾为 /v1${detail ? '（' + detail + '）' : ''}`;
  if (status === 429) return `${prefix}：请求过于频繁或额度不足${detail ? '（' + detail + '）' : ''}`;
  return detail ? `${prefix}：${detail}` : prefix;
}

/** 单次 POST，自建超时；响应头到达即清定时器，避免读完 body 后被误判超时 */
async function postChat(settings: Settings, body: unknown, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${settings.aiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.aiApiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function callAI(settings: Settings, messages: any[], timeoutMs = 15000, retries = 1): Promise<string> {
  if (!settings.aiApiKey) throw new Error('尚未配置 AI 密钥，请在设置中填写');
  const key = modelKey(settings);
  let withTemperature = !noTemperatureModels.has(key);
  let lastError: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      let resp = await postChat(settings, buildChatBody(settings, messages, withTemperature), timeoutMs);
      if (!resp.ok) {
        const body = await resp.text();
        if (withTemperature && isTemperatureRejected(resp.status, body)) {
          // 该模型不接受 temperature：去掉参数就地重试一次，并记住这个组合
          withTemperature = false;
          noTemperatureModels.add(key);
          resp = await postChat(settings, buildChatBody(settings, messages, false), timeoutMs);
          if (!resp.ok) throw new Error(describeAiError(resp.status, await resp.text()));
        } else {
          throw new Error(describeAiError(resp.status, body));
        }
      }
      const data = await resp.json();
      return data.choices?.[0]?.message?.content || '';
    } catch (e: any) {
      lastError = e;
      const retryable = e?.name === 'AbortError' || /5\d\d|timeout|network/i.test(String(e?.message || e));
      if (!retryable || attempt === retries) break;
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
    const raw = String(e?.message || e || '').trim();
    let hint = raw || '测试失败';
    // callAI 已把 4xx/5xx 整理成中文；这里只兜住网络层与超时
    if (!/^AI 服务返回/.test(hint)) {
      if (/AbortError|timeout/i.test(raw)) hint = '连接超时，请检查网络或代理';
      else if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|fetch failed|network/i.test(raw)) hint = '无法连接该地址，请检查网络、代理或地址拼写';
    }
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

/** AI 返回的课表/排班结构校验：字段不合法就整条丢弃，交给调用方降级到本地解析 */
export function validateScheduleFromAI(parsed: unknown, type: 'course' | 'shift', periods: string[]): { entries: any[]; warnings: string[] } {
  const warnings: string[] = [];
  const raw = (parsed as any)?.entries;
  if (!Array.isArray(raw)) throw new Error('AI 返回格式异常：entries 不是数组');
  const entries: any[] = [];
  raw.forEach((item: any, index: number) => {
    const title = String(item?.title || item?.course || item?.shift || '').trim();
    if (!title) { warnings.push(`第 ${index + 1} 条缺少名称`); return; }
    if (type === 'course') {
      const day = Number(item?.day);
      const period = Number(item?.period);
      if (!(day >= 1 && day <= 7)) { warnings.push(`第 ${index + 1} 条星期越界`); return; }
      if (!(period >= 1 && period <= periods.length)) { warnings.push(`第 ${index + 1} 条节次越界`); return; }
      entries.push({
        id: `course-${Date.now()}-${index}`,
        day, period, title: title.slice(0, 40),
        time: String(item?.time || '').slice(0, 40) || undefined,
        location: String(item?.location || '').slice(0, 40) || undefined,
        teacher: String(item?.teacher || '').slice(0, 40) || undefined,
        weeks: String(item?.weeks || '').slice(0, 40) || undefined,
      });
    } else {
      const date = String(item?.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { warnings.push(`第 ${index + 1} 条日期不合法`); return; }
      const employee = String(item?.employee || item?.name || '').trim();
      if (!employee) { warnings.push(`第 ${index + 1} 条缺少成员`); return; }
      entries.push({
        id: `shift-${Date.now()}-${index}`,
        date, employee: employee.slice(0, 20), shift: title.slice(0, 20),
        time: String(item?.time || '').slice(0, 40) || undefined,
        note: String(item?.note || '').slice(0, 80) || undefined,
      });
    }
  });
  return { entries, warnings };
}

/** 去掉同一天同一节次 / 同一人同一天的重复项，AI 经常把合并单元格重复输出 */
export function dedupeScheduleEntries<T extends Record<string, any>>(entries: T[], type: 'course' | 'shift'): T[] {
  const seen = new Set<string>();
  return entries.filter(e => {
    const key = type === 'course' ? `${e.day}|${e.period}|${e.title}` : `${e.date}|${e.employee}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 让 AI 把任意表格/图片文字整理成课表条目；失败时抛错，由调用方回退到本地解析 */
export async function parseCourseSchedule(settings: Settings, text: string, periodLabels: string[]): Promise<any[]> {
  const normalized = normalizeInputText(text).slice(0, 12000);
  const result = await callAI(settings, [
    {
      role: 'user',
      content: `下面是一份课程表文本（可能来自 Excel 粘贴、PDF 或截图识别，列顺序和表头都不固定）。请解析成课程条目。` +
        `节次列可用序号 1..${periodLabels.length} 表示，从第 1 节开始。` +
        `返回 JSON：{"entries":[{"day":1,"period":1,"title":"课程名","location":"地点","teacher":"老师","time":"时间","weeks":"周次"}]}。` +
        `day 为 1=周一 ... 7=周日。只返回 JSON。无法确定的字段用空字符串。\n\n课程表文本：\n${normalized}`,
    },
  ]);
  const parsed = JSON.parse(cleanJson(result));
  return validateScheduleFromAI(parsed, 'course', periodLabels).entries;
}

/** 让 AI 把排班表文本整理成班次条目 */
export async function parseShiftSchedule(settings: Settings, text: string): Promise<any[]> {
  const normalized = normalizeInputText(text).slice(0, 12000);
  const today = localToday();
  const result = await callAI(settings, [
    {
      role: 'user',
      content: `今天是 ${today}。下面是一份排班表文本（可能来自 Excel 粘贴、PDF 或截图识别，可能是“员工为行、日期为列”，也可能是转置或“日期 成员 班次”的长表）。` +
        `请逐格解析成班次条目。返回 JSON：{"entries":[{"date":"YYYY-MM-DD","employee":"姓名","shift":"早班","time":"08:00-16:00","note":"备注"}]}。` +
        `日期必须补全为 YYYY-MM-DD；没有年份时用离今天最近的那一年。休息/休假也要作为条目保留。只返回 JSON。\n\n排班表文本：\n${normalized}`,
    },
  ]);
  const parsed = JSON.parse(cleanJson(result));
  return validateScheduleFromAI(parsed, 'shift', []).entries;
}
