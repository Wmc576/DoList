import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/shared/types';
import {
  buildChatBody, dedupeScheduleEntries, isTemperatureRejected, testConnection, validateScheduleFromAI,
} from '../src/main/ai-service';

function makeSettings(patch: Partial<Settings> = {}): Settings {
  return {
    ...DEFAULT_SETTINGS,
    aiBaseUrl: 'https://api.example.com/v1',
    aiApiKey: 'sk-test',
    aiModel: 'test-model',
    ...patch,
  };
}

function jsonResponse(status: number, payload: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
    json: async () => payload,
  } as unknown as Response;
}

const fetchMock = vi.fn();

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('AI 请求体与 temperature 兼容', () => {
  it('默认携带 temperature=0.2', () => {
    const body = buildChatBody(makeSettings(), [{ role: 'user', content: 'hi' }], true);
    expect(body.temperature).toBe(0.2);
    expect(body.model).toBe('test-model');
  });

  it('降级时完全不发送 temperature 字段', () => {
    const body = buildChatBody(makeSettings(), [{ role: 'user', content: 'hi' }], false);
    expect('temperature' in body).toBe(false);
  });

  it('只有明确点名 temperature 的 400 才判定为不支持', () => {
    expect(isTemperatureRejected(400, '{"error":{"message":"omit temperature or set temperature=0"}}')).toBe(true);
    expect(isTemperatureRejected(400, '{"error":{"message":"invalid api key"}}')).toBe(false);
    expect(isTemperatureRejected(401, 'temperature')).toBe(false);
  });
});

describe('testConnection', () => {
  it('模型拒绝 temperature 时自动去掉参数重试并成功', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(400, {
        code: 'invalid_argument',
        error: { code: 'invalid_argument', message: 'qwen4-35b-a3b uses deterministic greedy decoding (temperature=0); omit temperature or set temperature=0', param: 'temperature' },
      }))
      .mockResolvedValueOnce(jsonResponse(200, { choices: [{ message: { content: 'ok' } }] }));

    const result = await testConnection(makeSettings({ aiModel: 'greedy-model' }));
    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const firstBody = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
    expect(firstBody.temperature).toBe(0.2);
    expect('temperature' in secondBody).toBe(false);
  });

  it('同一个「地址+模型」记住不再发 temperature，不会每次都多打一次', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(jsonResponse(200, { choices: [{ message: { content: 'ok' } }] }));
    // 先让该组合进入降级名单
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { error: { message: 'temperature must be 0' } }));
    await testConnection(makeSettings({ aiModel: 'cached-model' }));
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(jsonResponse(200, { choices: [{ message: { content: 'ok' } }] }));
    await testConnection(makeSettings({ aiModel: 'cached-model' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect('temperature' in body).toBe(false);
  });

  it('密钥无效时给出可读中文结论，不糊整段 JSON', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(jsonResponse(401, { error: { message: 'Invalid API key provided' } }));
    const result = await testConnection(makeSettings({ aiModel: 'bad-key-model' }));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('密钥无效');
    expect(result.message).not.toContain('{');
  });
});

describe('AI 导入：课表/排班结构校验', () => {
  const periods = ['第1节', '第2节', '第3节', '第4节'];

  it('课表：越界的星期和节次被丢弃，其余保留', () => {
    const { entries, warnings } = validateScheduleFromAI({
      entries: [
        { day: 3, period: 2, title: '数学', location: '301' },
        { day: 8, period: 2, title: '越界星期' },
        { day: 2, period: 9, title: '越界节次' },
        { day: 1, period: 1, title: '   ' },
      ],
    }, 'course', periods);
    expect(entries.map(e => e.title)).toEqual(['数学']);
    expect(entries[0].location).toBe('301');
    expect(warnings).toHaveLength(3);
  });

  it('排班：日期必须补全，缺成员直接拒绝', () => {
    const { entries, warnings } = validateScheduleFromAI({
      entries: [
        { date: '2026-12-01', employee: '张三', shift: '早班' },
        { date: '12-02', employee: '张三', shift: '晚班' },
        { date: '2026-12-03', shift: '早班' },
      ],
    }, 'shift', []);
    expect(entries).toHaveLength(1);
    expect(entries[0].shift).toBe('早班');
    expect(warnings).toHaveLength(2);
  });

  it('AI 把合并单元格重复输出时只保留一条', () => {
    const entries = [
      { day: 1, period: 1, title: '语文' },
      { day: 1, period: 1, title: '语文' },
      { day: 1, period: 2, title: '语文' },
    ];
    expect(dedupeScheduleEntries(entries, 'course')).toHaveLength(2);
    const shifts = [
      { date: '2026-12-01', employee: '张三' },
      { date: '2026-12-01', employee: '张三' },
      { date: '2026-12-01', employee: '李四' },
    ];
    expect(dedupeScheduleEntries(shifts, 'shift')).toHaveLength(2);
  });

  it('返回结构不对时抛错，交给调用方回退本地解析', () => {
    expect(() => validateScheduleFromAI({ items: [] }, 'course', periods)).toThrow(/entries/);
  });
});
