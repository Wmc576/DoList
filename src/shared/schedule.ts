import type { ScheduleData, ScheduleEntry, ScheduleType } from './types';

const DAY_TOKEN: Record<string, number> = {
  '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7,
  '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
  '周一': 1, '周二': 2, '周三': 3, '周四': 4, '周五': 5, '周六': 6, '周日': 7,
  '星期一': 1, '星期二': 2, '星期三': 3, '星期四': 4, '星期五': 5, '星期六': 6, '星期日': 7, '星期天': 7,
  'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5, 'Sat': 6, 'Sun': 7,
};

const DAY_PATTERN = /(周一|周二|周三|周四|周五|周六|周日|星期[一二三四五六日天]|星期天|Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i;
const STANDALONE_DAY = /^[一二三四五六日天]$/;

export const DEFAULT_SCHEDULE: ScheduleData = {
  name: '我的课表',
  type: 'course',
  periods: ['第1节', '第2节', '第3节', '第4节', '第5节', '第6节', '第7节', '第8节'],
  entries: [],
  parserVersion: 1,
  importedAt: 0,
};

function splitRow(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map(s => s.trim());
  if (line.includes(',') || line.includes('，')) return line.split(/[,，]/).map(s => s.trim());
  return line.split(/\s{2,}/).map(s => s.trim());
}

function dayFromToken(token: string): number | null {
  const clean = token.trim().replace(/[（(].*?[)）]/g, '').replace(/[:：].*$/, '');
  if (DAY_TOKEN[clean]) return DAY_TOKEN[clean];
  if (STANDALONE_DAY.test(clean)) return DAY_TOKEN[clean];
  const m = clean.match(DAY_PATTERN);
  return m ? DAY_TOKEN[m[1]] ?? null : null;
}

function parsePeriodLabel(label: string, index: number): { period: number; label: string } {
  const cleaned = label.trim();
  const n = cleaned.match(/(?:第\s*)?(\d{1,2})\s*节?/);
  const period = n ? Number(n[1]) : index + 1;
  return { period, label: cleaned || `第${period}节` };
}

function inferType(text: string, hint?: ScheduleType): ScheduleType {
  if (hint) return hint;
  if (/排班|值班|早班|中班|晚班|班次|轮班/.test(text)) return 'shift';
  if (/课表|课程|上课|教室|教师|老师|节/.test(text)) return 'course';
  return 'course';
}

function inferName(text: string, type: ScheduleType): string {
  const m = text.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,20})(课表|排班表|值班表|时间表)/);
  if (m) return `${m[1]}${m[2]}`;
  return type === 'course' ? '我的课表' : '我的排班表';
}

function parseCell(cell: string): Omit<ScheduleEntry, 'id' | 'day' | 'period'> | null {
  const raw = cell.trim();
  if (!raw || /^(无|—|-|\/|休息|休|无班|off)$/i.test(raw)) return null;
  const parts = raw.split(/[\n；;|@（）()]+/).flatMap(p => p.split(/\s+/)).map(s => s.trim()).filter(Boolean);
  const time = raw.match(/\d{1,2}:\d{2}\s*[-–~至]\s*\d{1,2}:\d{2}/)?.[0];
  const weeks = raw.match(/(第?\s*\d+\s*[-–~]\s*\d+\s*周|单周|双周|全周)/)?.[0];
  let teacher = parts.find(p => /(老师|教师|导师)/.test(p));
  if (!teacher && time && parts.length >= 3) {
    const candidate = parts[parts.length - 1];
    if (/^[\u4e00-\u9fa5]{2,4}$/.test(candidate)) teacher = candidate;
  }
  const location = parts.find(p => /(教室|楼|室|馆|会议室|操场|机房|地点)/.test(p) || /^[A-Za-z]?\d{3,4}$/.test(p));
  let title = parts.find(p => p !== teacher && p !== location && p !== time && p !== weeks) || parts[0] || raw;
  title = title.replace(/(老师|教师)[:：]?.*/, '').trim() || raw;
  const note = parts.filter(p => ![title, teacher, location, time, weeks].includes(p)).join(' ') || undefined;
  return { title: title.slice(0, 80), time, location, teacher, weeks, note };
}

function parseTable(text: string, type: ScheduleType): ScheduleData {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('文件内容为空');
  const rows = lines.map(splitRow);
  const headerScores = rows.map(r => r.filter(c => dayFromToken(c)).length);
  const bestScore = Math.max(0, ...headerScores);
  const headerIndex = bestScore >= 2 ? headerScores.indexOf(bestScore) : -1;
  let dayColumns: number[] = [];

  if (headerIndex >= 0) {
    dayColumns = rows[headerIndex]
      .map((c, i) => ({ c, i }))
      .filter(({ c }) => dayFromToken(c))
      .map(({ i }) => i);
  }

  if (!dayColumns.length) {
    const width = Math.max(...rows.map(r => r.length));
    dayColumns = Array.from({ length: Math.min(7, Math.max(0, width - 1)) }, (_, i) => i + 1);
  }

  const periods: string[] = [];
  const entries: ScheduleEntry[] = [];
  const startRow = headerIndex >= 0 ? headerIndex + 1 : 0;
  let seq = 0;
  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    const { period, label } = parsePeriodLabel(row[0] || '', r - startRow);
    if (!periods.some(p => p === label)) periods.push(label);
    for (const col of dayColumns) {
      const day = dayFromToken(headerIndex >= 0 ? rows[headerIndex][col] : '') ?? (col - dayColumns[0] + 1);
      const parsed = parseCell(row[col] || '');
      if (!parsed) continue;
      entries.push({ id: `sch-${Date.now()}-${seq++}`, day, period, ...parsed });
    }
  }

  return {
    ...DEFAULT_SCHEDULE,
    name: inferName(text, type),
    type,
    periods: periods.length ? periods : DEFAULT_SCHEDULE.periods,
    entries,
    rawText: text.slice(0, 20000),
    importedAt: Date.now(),
    parserVersion: 1,
  };
}

function parseInline(text: string, type: ScheduleType): ScheduleData {
  const entries: ScheduleEntry[] = [];
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  let seq = 0;
  for (const line of lines) {
    const dayMatch = line.match(DAY_PATTERN);
    if (!dayMatch) continue;
    const day = dayFromToken(dayMatch[1]);
    if (!day) continue;
    const periodMatch = line.match(/第?\s*(\d{1,2})\s*节/);
    const period = periodMatch ? Number(periodMatch[1]) : 1;
    const rest = line.slice(dayMatch.index! + dayMatch[0].length).replace(/第?\s*\d{1,2}\s*节/, '').trim();
    const parsed = parseCell(rest);
    if (parsed) entries.push({ id: `sch-${Date.now()}-${seq++}`, day, period, ...parsed });
  }
  return {
    ...DEFAULT_SCHEDULE,
    name: inferName(text, type),
    type,
    entries,
    rawText: text.slice(0, 20000),
    importedAt: Date.now(),
    parserVersion: 1,
  };
}

export function parseScheduleText(text: string, hint?: ScheduleType): ScheduleData {
  const normalized = text.replace(/\u00a0/g, ' ').trim();
  const type = inferType(normalized, hint);
  const lines = normalized.split(/\r?\n/).filter(Boolean);
  const looksLikeTable = lines.some(l => l.includes('\t') || l.includes(',') || l.includes('，') || /\s{2,}/.test(l));
  const data = looksLikeTable ? parseTable(normalized, type) : parseInline(normalized, type);
  if (!data.entries.length) throw new Error('未识别出课程或班次，请检查文件格式');
  return data;
}
