import type { CalendarData, CalendarWeek } from '../shared/types';

const CN_NUM: Record<string, number> = {
  '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10,
  '十一': 11, '十二': 12, '十三': 13, '十四': 14, '十五': 15, '十六': 16, '十七': 17, '十八': 18,
  '十九': 19, '二十': 20, '二十一': 21, '二十二': 22,
};

function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function yearForMonth(m: number, baseYear: number): number {
  return m >= 9 ? baseYear : baseYear + 1;
}

/** 无需 AI 的计划表解析：从 PDF 文本中提取周次、起止日期与备注 */
export function parseCalendarLocally(text: string): CalendarData {
  const yearMatch = text.match(/(20\d{2})\s*学年/);
  const baseYear = yearMatch ? +yearMatch[1] : new Date().getFullYear();

  const normalized = text
    .replace(/\s*月\s*/g, '月')
    .replace(/\s*日/g, '日')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = normalized.split(' ');

  const isWeekToken = (i: number): boolean => {
    const t = tokens[i]?.replace(/[；;:：，,。]/g, '');
    if (!t || !(t in CN_NUM)) return false;
    const next = tokens.slice(i + 1, i + 5).join(' ');
    return /\d/.test(next);
  };

  const weeks: CalendarWeek[] = [];
  // 跳过表头：周别 日 一 二 三 四 五 六 备 注
  const header = tokens.indexOf('周别');
  let i = header >= 0 ? header + 10 : 0;
  let currentMonth = 9;

  while (i < tokens.length) {
    if (!isWeekToken(i)) { i++; continue; }
    const week = CN_NUM[tokens[i].replace(/[；;:：，,。]/g, '')];
    i++;
    const seg: string[] = [];
    while (i < tokens.length && !isWeekToken(i)) { seg.push(tokens[i]); i++; }
    const fullSegment = seg.join(' ');
    // 备注开始于第一个较长的中文片段，前面的数字才是周网格日期
    const noteStart = fullSegment.search(/[\u4e00-\u9fa5]{2,}/);
    const segment = noteStart > 0 ? fullSegment.slice(0, noteStart) : fullSegment;
    const noteText = noteStart > 0 ? fullSegment.slice(noteStart) : '';

    const dateRegex = /(\d{1,2})月(\d{1,2})日/g;
    const explicit: { index: number; month: number; day: number }[] = [];
    let m: RegExpExecArray | null;
    while ((m = dateRegex.exec(segment)) !== null) explicit.push({ index: m.index, month: +m[1], day: +m[2] });

    const parsed: { y: number; m: number; d: number }[] = [];
    if (explicit.length) {
      for (const e of explicit) parsed.push({ y: yearForMonth(e.month, baseYear), m: e.month, d: e.day });
      currentMonth = explicit[0].month;
      const before = segment.slice(0, explicit[0].index).match(/\b\d{1,2}\b/g) || [];
      const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1;
      const prevYear = currentMonth === 1 || currentMonth === 9 ? baseYear : yearForMonth(prevMonth, baseYear);
      before.forEach(b => parsed.push({ y: prevYear, m: prevMonth, d: +b }));
      const last = explicit[explicit.length - 1];
      const after = segment.slice(last.index + `${last.month}月${last.day}日`.length).match(/\b\d{1,2}\b/g) || [];
      after.forEach(a => parsed.push({ y: yearForMonth(last.month, baseYear), m: last.month, d: +a }));
    } else {
      const nums = segment.match(/\b\d{1,2}\b/g) || [];
      nums.forEach(n => parsed.push({ y: yearForMonth(currentMonth, baseYear), m: currentMonth, d: +n }));
    }

    parsed.sort((a, b) => a.y - b.y || a.m - b.m || a.d - b.d);
    if (parsed.length >= 2) {
      const start = parsed[0], end = parsed[parsed.length - 1];
      const note = noteText
        .replace(/(\d{1,2}月\d{1,2}日(?:-\d{1,2}月\d{1,2}日)?)/g, ' ')
        .split(/[\s,，、；;：:]/)
        .filter(s => /[\u4e00-\u9fa5]/.test(s) && s.length > 1 && !(s in CN_NUM))
        .join(' ')
        .trim();
      weeks.push({ week, startDate: iso(start.y, start.m, start.d), endDate: iso(end.y, end.m, end.d), note: note.slice(0, 200) });
    }
  }

  if (weeks.length === 0) throw new Error('未能从计划表中解析出周次');
  const seen = new Set<number>();
  const unique = weeks.filter(w => { if (seen.has(w.week)) return false; seen.add(w.week); return true; }).sort((a, b) => a.week - b.week);
  return { name: `${baseYear}学年第一学期计划表（本地解析）`, weeks: unique };
}
