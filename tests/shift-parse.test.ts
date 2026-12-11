import { describe, expect, it } from 'vitest';
import { looksUnreliableCourse, looksUnreliableShift, parseShiftText } from '../src/shared/shift-schedule';

const NOW = new Date('2026-12-09T10:00:00');

describe('parseShiftText 布局兼容', () => {
  it('序号列 + 员工为行 + 完整日期表头', () => {
    const text = [
      '2026年12月排班表',
      '序号\t姓名\t2026-12-01\t2026-12-02\t2026-12-03\t2026-12-04',
      '1\t张三\t早班 08:00-16:00\t晚班\t休息\t早班',
      '2\t李四\t晚班\t晚班\t早班\t休息',
    ].join('\n');
    const d = parseShiftText(text, NOW);
    expect(d.entries).toHaveLength(8);
    expect(d.members).toEqual(['张三', '李四']);
    expect(d.entries.some(e => e.date === '2026-12-01' && e.employee === '张三' && e.shift === '早班' && e.time === '08:00-16:00')).toBe(true);
  });

  it('转置：员工为列，日期为行', () => {
    const text = [
      '12月排班',
      '日期\t张三\t李四\t王五',
      '12-01\t早班\t晚班\t休息',
      '12-02\t晚班\t早班\t早班',
      '12-03\t休息\t休息\t晚班',
    ].join('\n');
    const d = parseShiftText(text, NOW);
    expect(d.entries).toHaveLength(9);
    expect(d.entries.some(e => e.employee === '王五' && e.date === '2026-12-03' && e.shift === '晚班')).toBe(true);
  });

  it('日号网格：表头是 1..31', () => {
    const head = ['姓名', ...Array.from({ length: 31 }, (_, i) => String(i + 1))].join('\t');
    const row = (name: string) => [name, ...Array.from({ length: 31 }, (_, i) => (i % 3 === 0 ? '早班' : i % 3 === 1 ? '晚班' : '休息'))].join('\t');
    const d = parseShiftText(['2026年12月排班表', head, row('张三'), row('李四')].join('\n'), NOW);
    expect(d.members).toEqual(['张三', '李四']);
    expect(d.entries).toHaveLength(62);
    expect(d.entries.some(e => e.date === '2026-12-01' && e.employee === '张三' && e.shift === '早班')).toBe(true);
  });

  it('一周片段：只有 1~5 的日号也能认', () => {
    const text = ['排班', '\t1\t2\t3\t4\t5', '张三\tA班\tB班\tC班\tD班\tA班', '李四\tB班\tC班\tD班\tA班\tB班', '', '王五\tD班\tA班\tB班\tC班\tD班'].join('\n');
    const d = parseShiftText(text, NOW);
    expect(d.members).toEqual(['张三', '李四', '王五']);
    expect(d.entries).toHaveLength(15);
    expect(d.entries.some(e => e.employee === '王五' && e.date === '2026-12-05' && e.shift === 'D班')).toBe(true);
  });

  it('数字行不是日期表头：金额表不会被误读成排班', () => {
    const text = ['报销单', '项目\t1\t2\t3\t4', '差旅\t120\t340\t560\t780', '餐费\t30\t45\t60\t75'].join('\n');
    const d = parseShiftText(text, NOW);
    expect(d.entries).toHaveLength(0);
    expect(d.members).toEqual([]);
  });
  it('长表：日期 成员 班次', () => {
    const text = ['日期\t成员\t班次', '2026-12-01\t张三\t早班 08:00-16:00', '2026-12-01\t李四\t晚班 16:00-24:00', '2026-12-02\t张三\t休息'].join('\n');
    const d = parseShiftText(text, NOW);
    expect(d.entries).toHaveLength(3);
    expect(d.entries.some(e => e.employee === '张三' && e.date === '2026-12-01' && e.shift === '早班' && e.time === '08:00-16:00')).toBe(true);
    expect(d.entries.some(e => e.employee === '李四' && e.date === '2026-12-01' && e.shift === '晚班' && e.time === '16:00-24:00')).toBe(true);
  });

  it('合并单元格留空时沿用上一个员工', () => {
    // 真实导出里姓名只在合并区第一行出现，下面几行留空
    const text = ['12月排班', '姓名\t12-01\t12-02\t12-03', '张三\t早班\t晚班\t早班', '\t休息\t休息\t晚班'].join('\n');
    const d = parseShiftText(text, NOW);
    expect(d.members).toEqual(['张三']);
    expect(d.entries.filter(e => e.employee === '张三').map(e => e.shift)).toEqual(['早班', '晚班', '早班']);
  });

  it('忽略合计行，且不把时间串当成人名', () => {
    const text = ['12月排班', '姓名\t12-01\t12-02\t12-03', '张三\t早班\t晚班\t早班', '合计\t3\t3\t3'].join('\n');
    const d = parseShiftText(text, NOW);
    expect(d.members).toEqual(['张三']);
    expect(d.entries).toHaveLength(3);
  });
});

describe('解析质量判断：什么时候该交给 AI 重来', () => {
  it('完全没解析出内容时认为不可信', () => {
    expect(looksUnreliableShift({ members: [], entries: [] }, '随便一段话')).toBe(true);
  });

  it('把序号当成姓名时认为不可信', () => {
    const data = { members: ['1', '2'], entries: [{ employee: '1', shift: '早班' }, { employee: '2', shift: '晚班' }] };
    expect(looksUnreliableShift(data, '姓名\t12-01\t12-02\n1\t早班\t晚班\n2\t晚班\t早班')).toBe(true);
  });

  it('表格很大但只读出零星几格时认为不可信', () => {
    const text = Array.from({ length: 12 }, () => '张三\t早班\t晚班\t早班\t休息').join('\n');
    expect(looksUnreliableShift({ members: ['张三'], entries: [{ employee: '张三', shift: '早班' }] }, text)).toBe(true);
  });

  it('正常解析结果不会误判', () => {
    const text = ['姓名\t12-01\t12-02\t12-03', '张三\t早班\t晚班\t早班', '李四\t晚班\t早班\t晚班'].join('\n');
    const d = parseShiftText(text, NOW);
    expect(looksUnreliableShift(d, text)).toBe(false);
  });

  it('课表条目太少同样判定为不可信', () => {
    const many = Array.from({ length: 30 }, (_, i) => '周' + (i % 7 + 1) + '\t第' + (i % 8 + 1) + '节\t课程' + i).join('\n');
    expect(looksUnreliableCourse({ entries: [{ id: 'a' }] }, many)).toBe(true);
  });
});
