import type { ScheduleData, ScheduleEntry } from './types';
import { normalizeInputText } from './text-normalize';

const DEFAULT_NAME = '我的排班表';

function dateOf(token: string, year: number): string | null {
  const raw = token.trim();
  let m = raw.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) return `${m[1]}-${String(+m[2]).padStart(2, '0')}-${String(+m[3]).padStart(2, '0')}`;
  m = raw.match(/(?:^|\D)(\d{1,2})[-/.月](\d{1,2})(?:日)?/);
  if (m) return `${year}-${String(+m[1]).padStart(2, '0')}-${String(+m[2]).padStart(2, '0')}`;
  return null;
}

function rowsFromText(text: string): string[][] {
  return text.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    if (line.includes('\t')) return line.split('\t').map(c => c.trim());
    if (/[,，]/.test(line)) return line.split(/[,，]/).map(c => c.trim());
    return line.split(/\s{2,}/).map(c => c.trim());
  });
}

function makeEntry(date: string, employee: string, shift: string, index: number): ScheduleEntry | null {
  if (!date || !employee || !shift) return null;
  const time = shift.match(/\d{1,2}[:：]\d{2}\s*[-–~至]\s*\d{1,2}[:：]\d{2}/)?.[0].replace(/\s/g, '');
  const code = shift.match(/^\s*(早班|中班|晚班|夜班|休息|休假|调休|行政班|早|中|晚|夜|休|年假|事假)/)?.[1]
    || shift.slice(0, 8);
  return {
    id: `shift-${Date.now()}-${index}`,
    day: +date.slice(-2),
    period: index,
    title: `${employee} ${code}`,
    employee,
    shift: code,
    date,
    time,
    note: shift.length > 8 ? shift.slice(0, 80) : undefined,
  };
}

/** 排班表专用解析：日期列 + 成员行，或“日期 成员 班次”的行格式 */
export function parseShiftText(text: string, now = new Date()): ScheduleData {
  const normalized = normalizeInputText(text);
  const rows = rowsFromText(normalized);
  const year = now.getFullYear();
  const entries: ScheduleEntry[] = [];
  let index = 0;

  let headerIndex = -1;
  const headerDates: (string | null)[] = [];
  rows.forEach((row, i) => {
    const dates = row.map(cell => dateOf(cell, year));
    if (dates.filter(Boolean).length >= 3) { headerIndex = i; headerDates.splice(0, headerDates.length, ...dates); }
  });

  if (headerIndex >= 0) {
    for (let r = headerIndex + 1; r < rows.length; r++) {
      const employee = rows[r][0] || '';
      if (!employee || dateOf(employee, year)) continue;
      for (let c = 1; c < rows[r].length; c++) {
        const date = headerDates[c];
        const entry = makeEntry(date || '', employee, rows[r][c] || '', index++);
        if (entry) entries.push(entry);
      }
    }
  } else {
    for (const row of rows) {
      const date = row.map(cell => dateOf(cell, year)).find(Boolean);
      if (!date) continue;
      const employee = row.find(cell => cell !== date && !/早|中|晚|夜|休|\d{1,2}[:：]\d{2}/.test(cell)) || '成员';
      const shift = row.filter(cell => cell !== date && cell !== employee).join(' ');
      const entry = makeEntry(date, employee, shift, index++);
      if (entry) entries.push(entry);
    }
  }

  const employees = [...new Set(entries.map(e => e.employee).filter((v): v is string => !!v))];
  return {
    name: DEFAULT_NAME,
    type: 'shift',
    periods: employees,
    entries,
    rawText: normalized.slice(0, 20000),
    importedAt: Date.now(),
    parserVersion: 1,
  };
}
