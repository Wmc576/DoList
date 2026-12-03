import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseScheduleText } from '../src/shared/schedule';
import { sheetToTsv } from '../src/main/sheet-rows';

describe('parseScheduleText', () => {
  it('parses a tab-separated course table', () => {
    const text = [
      '高一(1)班课表',
      '节次\t周一\t周二\t周三\t周四\t周五',
      '第1节\t语文 三楼301 张联系人\t数学\t英语\t物理\t化学',
      '第2节\t体育@操场\t历史\t语文\t地理\t生物 王联系人',
    ].join('\n');
    const data = parseScheduleText(text);
    expect(data.type).toBe('course');
    expect(data.entries).toHaveLength(10);
    expect(data.entries[0]).toMatchObject({ day: 1, period: 1, title: '语文', location: '三楼301', teacher: '张联系人' });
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
    const data = parseScheduleText('周一 第3节 数学 三楼302 李联系人\n周五 第5节 班会');
    expect(data.entries).toHaveLength(2);
    expect(data.entries[0]).toMatchObject({ day: 1, period: 3, title: '数学' });
    expect(data.entries[1]).toMatchObject({ day: 5, period: 5, title: '班会' });
  });

  it('expands vertically merged period cells without losing the second row', () => {
    const text = [
      '节次\t周一\t周二',
      '第1节\t高等数学 张三 教101\t英语',
      '第1节\t高等数学 张三 教101\t体育',
      '第3节\t语文\t',
    ].join('\n');
    const data = parseScheduleText(text);
    expect(data.periods).toEqual(['第1节', '第2节', '第3节']);
    expect(data.entries.filter(e => e.day === 1 && e.period === 2)).toHaveLength(1);
    expect(data.entries[0]).toMatchObject({ title: '高等数学', teacher: '张三', location: '教101' });
  });

  it('parses transposed tables where weekdays are rows', () => {
    const text = [
      '节次\t第1节\t第2节',
      '星期一\t语文\t数学',
      '星期二\t英语\t物理',
    ].join('\n');
    const data = parseScheduleText(text);
    expect(data.entries).toHaveLength(4);
    expect(data.entries[0]).toMatchObject({ day: 1, period: 1, title: '语文' });
    expect(data.entries[3]).toMatchObject({ day: 2, period: 2, title: '物理' });
  });

  it('handles a two-level header with section and period columns', () => {
    const text = [
      '时段\t节次\t周一\t周二',
      '上午\t第1节\t语文\t数学',
      '下午\t第2节\t英语\t物理',
    ].join('\n');
    const data = parseScheduleText(text);
    expect(data.periods).toEqual(['第1节', '第2节']);
    expect(data.entries).toHaveLength(4);
    expect(data.entries[0]).toMatchObject({ day: 1, period: 1, title: '语文' });
  });

  it('parses single-space aligned OCR text', () => {
    const text = [
      '节次 星期一 星期二 星期三',
      '第1节 语文 数学 英语',
      '第2节 体育 音乐 美术',
    ].join('\n');
    const data = parseScheduleText(text);
    expect(data.entries).toHaveLength(6);
    expect(data.entries[2]).toMatchObject({ day: 3, period: 1, title: '英语' });
    expect(data.entries[5]).toMatchObject({ day: 3, period: 2, title: '美术' });
  });

  it('merges OCR word gaps inside a course cell', () => {
    const text = '节次\t星期一\n第1节\t高等 数学 张联系人';
    const data = parseScheduleText(text);
    expect(data.entries[0]).toMatchObject({ day: 1, title: '高等数学', teacher: '张联系人' });
  });

  it('splits a period range into consecutive entries', () => {
    const data = parseScheduleText('周一 第1-2节 数学 李联系人');
    expect(data.entries.map(e => e.period)).toEqual([1, 2]);
    expect(data.entries[1]).toMatchObject({ day: 1, title: '数学' });
  });

  it('throws a helpful error for unrelated text', () => {
    expect(() => parseScheduleText('这是一段普通的会议通知')).toThrow(/未识别出课程/);
  });

  it('expands merged worksheet cells before parsing', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['节次', '周一', '周二'],
      ['第1节', '高等数学', '英语'],
      ['', '', '体育'],
      ['第3节', '语文', ''],
    ]);
    sheet['!merges'] = [
      { s: { r: 1, c: 0 }, e: { r: 2, c: 0 } },
      { s: { r: 1, c: 1 }, e: { r: 2, c: 1 } },
    ];
    const tsv = sheetToTsv(sheet);
    expect(tsv.split('\n')[1]).toBe('第1节\t高等数学\t英语');
    expect(tsv.split('\n')[2]).toBe('第1节\t高等数学\t体育');

    const data = parseScheduleText(tsv);
    expect(data.periods).toEqual(['第1节', '第2节', '第3节']);
    expect(data.entries.filter(e => e.title === '高等数学')).toHaveLength(2);
    expect(data.entries.find(e => e.title === '语文')).toMatchObject({ day: 1, period: 3 });
  });
});
