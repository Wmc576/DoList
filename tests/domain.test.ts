import { describe, it, expect } from 'vitest';
import { parseQuickAdd } from '../src/shared/nlp';
import { nextDueDate, recurrenceLabel } from '../src/shared/recurrence';
import { resolveDate } from '../src/shared/date';
import { extractTodosLocally } from '../src/main/local-extract';
import { parseCalendarLocally } from '../src/main/local-calendar';
import { currentWeekInfo } from '../src/main/calendar-service';
import { parseBatchText } from '../src/shared/batch-import';
import { normalizeInputText } from '../src/shared/text-normalize';
import { validateExtractedTodos, chunkText } from '../src/main/ai-service';
import { postProcessOcr } from '../src/main/ocr-service';
import { parseTodosPipeline, fuseTodos } from '../src/shared/nlp-pipeline';
import { parseShiftText } from '../src/shared/shift-schedule';
import { calendarDayInfo } from '../src/shared/calendar-day';
import fixtures from './fixtures/notices.json';

const NOW = new Date(2026, 11, 1); // 2026-12-01 周二

describe('日期解析', () => {
  it('解析绝对日期', () => {
    expect(resolveDate('请于12月5日前提交', NOW)).toBe('2026-12-05');
    expect(resolveDate('2027年1月10日', NOW)).toBe('2027-01-10');
  });
  it('解析相对日期', () => {
    expect(resolveDate('明天交材料', NOW)).toBe('2026-12-02');
    expect(resolveDate('下周一开会', NOW)).toBe('2026-12-07');
    expect(resolveDate('月底总结', NOW)).toBe('2026-12-31');
  });
  it('解析扩展日期', () => {
    expect(resolveDate('下周末前提交', NOW)).toBe('2026-12-12');
    expect(resolveDate('下个月5日', NOW)).toBe('2027-01-05');
    expect(resolveDate('3个工作日后', NOW)).toBe('2026-12-04');
  });
});

describe('自然语言速记', () => {
  it('解析标题/日期/分类/优先级', () => {
    const r = parseQuickAdd('周五下午交阶段测评成绩 #工作 !高', NOW);
    expect(r.dueDate).toBe('2026-12-04');
    expect(r.category).toBe('工作');
    expect(r.priority).toBe('high');
    expect(r.title).toContain('阶段测评成绩');
    expect(r.note).toBe('下午');
  });
  it('识别自然语言重复规则', () => {
    expect(parseQuickAdd('每3天提交进度', NOW)).toMatchObject({ recurrence: 'everyNDays', recurrenceInterval: 3 });
    expect(parseQuickAdd('每周五复盘', NOW)).toMatchObject({ recurrence: 'weekday', recurrenceWeekday: 5 });
  });
});

describe('批量导入', () => {
  it('解析表格粘贴文本', () => {
    const rows = parseBatchText('提交本月方案\t11月27日\t工作\t高\n阶段测评监考\t12月5日\t学习\t普通');
    expect(rows.length).toBe(2);
    expect(rows[0].title).toContain('提交本月方案');
    expect(rows[0].dueDate).toBe('2026-11-27');
    expect(rows[0].category).toBe('工作');
    expect(rows[0].priority).toBe('high');
  });
});

describe('周期规则', () => {
  it('按天/周/月推进', () => {
    expect(nextDueDate('2026-12-01', 'daily')).toBe('2026-12-02');
    expect(nextDueDate('2026-12-01', 'weekly')).toBe('2026-12-08');
    expect(nextDueDate('2026-12-01', 'monthly')).toBe('2027-01-01');
    expect(nextDueDate('2026-12-04', 'workday')).toBe('2026-12-07');
  });
  it('跳过指定日期', () => {
    expect(nextDueDate('2026-12-01', 'weekly', ['2026-12-08'])).toBe('2026-12-15');
  });
  it('支持每隔 N 天与指定周几', () => {
    expect(nextDueDate('2026-12-01', 'everyNDays', [], { interval: 3 })).toBe('2026-12-04');
    expect(nextDueDate('2026-12-01', 'weekday', [], { weekday: 5 })).toBe('2026-12-04');
    expect(recurrenceLabel('everyNDays', { interval: 3 })).toBe('每 3 天');
    expect(recurrenceLabel('weekday', { weekday: 5 })).toBe('每周五');
  });
});

describe('本地事项提取', () => {
  it('从通知文本提取两条待办', () => {
    const items = extractTodosLocally('请于11月27日前提交本月方案。下周一前完成阶段测评成绩录入。', undefined, NOW);
    expect(items.length).toBe(2);
    expect(items[0].title).toContain('提交本月方案');
    expect(items[0].dueDate).toBe('2026-11-27');
    expect(items[1].dueDate).toBe('2026-12-07');
  });

  it('从一段话提炼多件事及关键信息', () => {
    const items = extractTodosLocally('请各位联系人于11月27日前提交本月方案，下周一前完成阶段测评成绩录入，周五下午三点组织项目组会议，务必统计成员出勤情况。', undefined, NOW);
    expect(items.length).toBe(4);
    expect(items.map(i => i.title).join('|')).toContain('提交本月方案');
    expect(items.map(i => i.title).join('|')).toContain('完成阶段测评成绩录入');
    expect(items.map(i => i.title).join('|')).toContain('组织项目组会议');
    expect(items.map(i => i.title).join('|')).toContain('统计成员出勤情况');
    expect(items[0].dueDate).toBe('2026-11-27');
    expect(items[1].dueDate).toBe('2026-12-07');
    expect(items.some(i => i.category === '工作')).toBe(true);
    expect(items.some(i => i.priority === 'high')).toBe(true);
  });

  it('同上继承上下文，延期修改上一条', () => {
    const items = extractTodosLocally('周五前提交方案。同上，统计出勤。延期到下周一。', undefined, NOW);
    expect(items.length).toBe(2);
    expect(items[0].dueDate).toBe('2026-12-04');
    expect(items[1].title).toContain('同上');
    expect(items[1].dueDate).toBe('2026-12-07');
  });

  it('同天同名不同备注不去重', () => {
    const items = extractTodosLocally('周五前提交本月方案（工作处），周五前提交本月方案（教研室，附电子版）。');
    expect(items.length).toBe(2);
  });
});

describe('文本归一化与 AI 校验', () => {
  it('归一化全角字符、HTML 与 URL', () => {
    const out = normalizeInputText('请于１２月５日前提交＜b＞方案＜/b＞ https://example.com  🎉');
    expect(out).toContain('12月5日前提交');
    expect(out).not.toContain('<b>');
    expect(out).not.toContain('example.com');
  });

  it('拒绝结构错误的 AI 返回', () => {
    expect(() => validateExtractedTodos({ title: 'x' })).toThrow();
    const result = validateExtractedTodos([{ title: '提交方案', dueDate: 'bad', category: '未知', priority: '紧急' }]);
    expect(result.items[0].dueDate).toBe('');
    expect(result.items[0].category).toBe('其他');
    expect(result.items[0].priority).toBe('normal');
    expect(result.items[0].source).toBe('ai');
  });

  it('长文本按句分段', () => {
    const text = Array.from({ length: 900 }, (_, i) => `第${i}件事，请于明天完成。`).join('');
    expect(chunkText(text, 800).length).toBeGreaterThan(1);
  });

  it('OCR 后处理清理页码与日期斜杠', () => {
    expect(postProcessOcr('请于12/5前提交\n第 1 页\n方案')).toContain('12-5前提交');
  });

  it('CSV 引号内逗号不切列', () => {
    const rows = parseBatchText('"提交本月方案，含附件"\t12月5日\t工作\t高');
    expect(rows[0].title).toContain('本月方案,含附件');
  });

  it('取消事项修改上一条', () => {
    const items = extractTodosLocally('周五前提交方案。取消。');
    expect(items.length).toBe(1);
    expect(items[0].title).toContain('已取消');
    expect(items[0].dueDate).toBe('');
  });

  it('回归样本集全部通过', () => {
    for (const fixture of fixtures) {
      const { items } = parseTodosPipeline(fixture.text, undefined, NOW);
      const titles = items.map(i => i.title).join('|');
      const dates = items.map(i => i.dueDate);
      for (const title of fixture.expectedTitles) expect(titles).toContain(title);
      for (const date of fixture.expectedDates) expect(dates).toContain(date);
    }
  });

  it('双通道融合不重复且 AI 优先', () => {
    const local = extractTodosLocally('周五前提交方案。');
    const ai = [{ ...local[0], source: 'ai' as const, confidence: 0.95 }];
    expect(fuseTodos(ai, local).length).toBe(1);
  });

  it('日历格显示农历、节日与法定假日', () => {
    expect(calendarDayInfo(new Date(2026, 11, 4)).caption).toBe('廿六');
    expect(calendarDayInfo(new Date(2026, 1, 17)).caption).toBe('春节');
    expect(calendarDayInfo(new Date(2026, 9, 1)).caption).toBe('国庆节');
    expect(calendarDayInfo(new Date(2026, 9, 2)).caption).toBe('休');
    expect(calendarDayInfo(new Date(2026, 3, 5)).caption).toBe('清明');
  });

  it('排班表按日期列解析为独立数据', () => {
    const shift = parseShiftText('成员\t12-01\t12-02\t12-03\n张三\t早班\t中班\t休息\n李四\t晚班\t早班\t夜班', NOW);
    expect(shift.type).toBe('shift');
    expect(shift.entries).toHaveLength(6);
    expect(shift.entries[0]).toMatchObject({ date: '2026-12-01', employee: '张三', shift: '早班' });
    expect(shift.members).toEqual(['张三', '李四']);
    expect('period' in shift.entries[0]).toBe(false);
  });
});

describe('计划表解析与周次', () => {
  it('解析样例计划表文本', () => {
    const sample = `示例机构 2026学年第一学期计划表 示例部门 2026年9月 周别 日 一 二 三 四 五 六 备 注 一 30 31 9月1日 2 3 4 5 教职工报到 二 6 7 8 9 10 11 12 三 13 14 15 16 17 18 19`;
    const cal = parseCalendarLocally(sample);
    expect(cal.weeks.length).toBe(3);
    expect(cal.weeks[0].startDate).toBe('2026-08-30');
    expect(cal.weeks[0].endDate).toBe('2026-09-05');
    const info = currentWeekInfo(cal, new Date(2026, 8, 2));
    expect(info.week.week).toBe(1);
    expect(info.inSemester).toBe(true);
  });
});
