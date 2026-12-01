import type { ExtractedTodo, Settings, CalendarData } from '../shared/types';

function cleanJson(text: string): string {
  return text.replace(/```json/gi, '').replace(/```/g, '').trim();
}

async function callAI(settings: Settings, messages: any[]): Promise<string> {
  if (!settings.aiApiKey) throw new Error('尚未配置 AI 密钥，请在设置中填写');
  const resp = await fetch(`${settings.aiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.aiApiKey}`,
    },
    body: JSON.stringify({ model: settings.aiModel, messages, temperature: 0.2 }),
  });
  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`AI 服务调用失败 (${resp.status}): ${body.slice(0, 200)}`);
  }
  const data = await resp.json();
  return data.choices?.[0]?.message?.content || '';
}

export async function extractTodos(settings: Settings, text: string, imageBase64?: string): Promise<ExtractedTodo[]> {
  const today = new Date().toISOString().slice(0, 10);
  const content: any[] = [];
  if (text) content.push({ type: 'text', text: `今天是 ${today}。请从下面的学校通知内容中提取所有待办事项。\n\n通知内容：\n${text}` });
  if (imageBase64) content.push({ type: 'image_url', image_url: { url: imageBase64 } });
  content.push({
    type: 'text',
    text: '请以 JSON 数组返回，每个元素格式：{"title":"事项标题","dueDate":"YYYY-MM-DD","category":"教务|教学|学生|个人|其他","priority":"high|normal|low"}。将相对时间（如下周一、月底）换算成具体日期。只返回 JSON，不要其他文字。若无法判断截止时间，dueDate 用空字符串。',
  });

  const result = await callAI(settings, [{ role: 'user', content }]);
  const parsed = JSON.parse(cleanJson(result));
  if (!Array.isArray(parsed)) throw new Error('AI 返回格式异常');
  return parsed.map((x: any) => ({
    title: String(x.title || '').trim(),
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(x.dueDate) ? x.dueDate : '',
    category: ['教务', '教学', '学生', '个人', '其他'].includes(x.category) ? x.category : '其他',
    priority: ['high', 'normal', 'low'].includes(x.priority) ? x.priority : 'normal',
    confidence: 0.9,
    lowConfidence: !/^\d{4}-\d{2}-\d{2}$/.test(x.dueDate || ''),
  })).filter((x: ExtractedTodo) => x.title);
}

export async function parseCalendar(settings: Settings, text: string): Promise<CalendarData> {
  const result = await callAI(settings, [
    {
      role: 'user',
      content: `请从以下校历文本中解析出周次信息。返回 JSON：{"name":"校历名称","weeks":[{"week":1,"startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","note":"该周备注"}]}。一周从周日到周六。只返回 JSON。\n\n校历文本：\n${text.slice(0, 12000)}`,
    },
  ]);
  const parsed = JSON.parse(cleanJson(result));
  if (!Array.isArray(parsed.weeks) || parsed.weeks.length === 0) throw new Error('未能从校历中解析出周次');
  return {
    name: String(parsed.name || '导入的校历'),
    weeks: parsed.weeks.map((w: any) => ({
      week: Number(w.week),
      startDate: String(w.startDate),
      endDate: String(w.endDate),
      note: String(w.note || ''),
    })).filter((w: any) => /^\d{4}-\d{2}-\d{2}$/.test(w.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(w.endDate)),
  };
}
