import { describe, expect, it } from 'vitest';
import { parseScheduleText } from '../src/shared/schedule';

describe('parseScheduleText', () => {
  it('parses a tab-separated course table', () => {
    const text = [
      '高一(1)班课表',
      '节次\t周一\t周二\t周三\t周四\t周五',
      '第1节\t语文 三楼301 张老师\t数学\t英语\t物理\t化学',
      '第2节\t体育@操场\t历史\t语文\t地理\t生物 王老师',
    ].join('\n');
    const data = parseScheduleText(text);
    expect(data.type).toBe('course');
    expect(data.entries).toHaveLength(10);
    expect(data.entries[0]).toMatchObject({ day: 1, period: 1, title: '语文', location: '三楼301', teacher: '张老师' });
    expect(data.entries[5]).toMatchObject({ day: 1, period: 2, title: '体育', location: '操场' });
    expect(data.periods).toEqual(['第1节', '第2节']);
  });

  it('parses a shift table with time ranges', () => {
    const text = [
      '九月排班表',
      '周一,周二,周三',
      '早班 09:00-17:00 张明,休息,晚班 14:00-22:00 李华',
    ].join('\n');
    const data = parseScheduleText(text);
    expect(data.type).toBe('shift');
    expect(data.entries).toHaveLength(2);
    expect(data.entries[0]).toMatchObject({ day: 1, time: '09:00-17:00', teacher: '张明' });
    expect(data.entries[1]).toMatchObject({ day: 3, title: '晚班' });
  });

  it('parses inline schedule lines', () => {
    const data = parseScheduleText('周一 第3节 数学 三楼302 李老师\n周五 第5节 班会');
    expect(data.entries).toHaveLength(2);
    expect(data.entries[0]).toMatchObject({ day: 1, period: 3, title: '数学' });
    expect(data.entries[1]).toMatchObject({ day: 5, period: 5, title: '班会' });
  });
});
