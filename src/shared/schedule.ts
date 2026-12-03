import type { ScheduleData, ScheduleEntry, ScheduleType } from './types';

const DAY_WORDS: Record<string, number> = {
  '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7,
  '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
};
const EN_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_TOKEN_RE = /(?:星期|周)\s*[一二三四五六日天1-7]|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/gi;
const DAY_HEADER_RE = /^(?:星期|周)\s*[一二三四五六日天1-7]$/;
const PERIOD_LABEL_RE = /^(?:第?\s*\d{1,2}\s*(?:[-–~至]\s*\d{1,2})?\s*节?|\d{1,2}\s*[:：]\s*\d{2}(?:\s*[-–~至]\s*\d{1,2}\s*[:：]\s*\d{2})?|上午|下午|晚上|早读|午休|晚自习|课间|时间|节次|时段)$/;
const EMPTY_CELL_RE = /^(?:无|无课|无班|没有|休|休息|空|空课|—|–|-|－|\/|\\|off|none|n\/a|×|✕)$/i;
const NAME_BLOCK_RE = /(课|班|会|操|楼|室|馆|院|系|部|校|级|组|处|中心|实验|活动|讲座|会议)/;

export const DEFAULT_SCHEDULE: ScheduleData = {
  name: '我的课表',
  type: 'course',
  periods: ['第1节', '第2节', '第3节', '第4节', '第5节', '第6节', '第7节', '第8节'],
  entries: [],
  parserVersion: 2,
  importedAt: 0,
};

/** 把单元格文本识别成 1（周一）~ 7（周日） */
export function dayFromToken(token: string): number | null {
  const clean = (token || '')
    .replace(/[\s\u00a0]/g, '')
    .replace(/[（(].*?[)）]/g, '')
    .replace(/[:：].*$/, '');
  if (!clean) return null;
  const cn = clean.match(/(?:星期|周)([一二三四五六日天1-7])/);
  if (cn) return DAY_WORDS[cn[1]] ?? null;
  if (/^[一二三四五六日天]$/.test(clean)) return DAY_WORDS[clean] ?? null;
  if (/^[1-7]$/.test(clean)) return Number(clean);
  const en = clean.slice(0, 3).toLowerCase();
  const idx = EN_DAYS.indexOf(en);
  return idx >= 0 ? idx + 1 : null;
}

function inferType(text: string, hint?: ScheduleType): ScheduleType {
  if (hint) return hint;
  if (/排班|值班|早班|中班|晚班|班次|轮班/.test(text)) return 'shift';
  return 'course';
}

function inferName(text: string, type: ScheduleType): string {
  const m = text.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,20})(课表|排班表|值班表|时间表)/);
  if (m) return `${m[1]}${m[2]}`;
  return type === 'course' ? '我的课表' : '我的排班表';
}

/** 按显式分隔符（换行 / 分号 / 竖线 / 括号 / 空白）切分单元格内容 */
function splitCellParts(raw: string): string[] {
  const segments = raw
    .replace(/\r/g, '\n')
    .split(/[\n;；|@＠]+/)
    .flatMap(seg => seg.replace(/[（(]/g, '\n').replace(/[)）]/g, '\n').split('\n'));
  const parts = segments.map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) return parts;
  return raw.split(/[\s,，、]+/).map(s => s.trim()).filter(Boolean);
}

function pickLocation(text: string): string | undefined {
  const m = text.match(/([\u4e00-\u9fa5]{1,6}(?:楼|馆|室|厅|场|厦|机房|实验室|教室|校区)[A-Za-z0-9\-]*|[A-Za-z]{1,4}\d{2,4}[A-Za-z]?|[\u4e00-\u9fa5]{1,2}\d{2,4})/);
  return m ? m[1] : undefined;
}

function pickTeacher(text: string, parts: string[], hasAnchor: boolean): string | undefined {
  const labeled = parts.find(p => /(联系人|负责人|导师|讲师)/.test(p))
    || text.match(/([\u4e00-\u9fa5]{2,4}(?:联系人|负责人|导师|讲师))/)?.[1];
  if (labeled) return labeled.slice(0, 20);
  if (!hasAnchor || parts.length < 3) return undefined;
  const candidates = parts.filter(p =>
    /^[\u4e00-\u9fa5]{2,3}$/.test(p) && !NAME_BLOCK_RE.test(p));
  return candidates.length ? candidates[candidates.length - 1] : undefined;
}

function parseCell(cell: string): Omit<ScheduleEntry, 'id' | 'day' | 'period'> | null {
  const raw = (cell || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
  if (!raw || EMPTY_CELL_RE.test(raw)) return null;
  if (PERIOD_LABEL_RE.test(raw)) return null;

  const time = raw.match(/\d{1,2}\s*[:：]\s*\d{2}\s*[-–~至]\s*\d{1,2}\s*[:：]\s*\d{2}/)?.[0]
    ?.replace(/\s*[:：]\s*/g, ':').replace(/\s*[-–~至]\s*/, '-');
  const weekMatches = raw.match(/(?:第\s*)?\d{1,2}\s*[-–~至]\s*\d{1,2}\s*周|单周|双周|(?:第\s*)?\d{1,2}\s*周/g);
  const weeks = weekMatches?.slice(0, 2).join(' ');

  const parts = splitCellParts(raw);
  const location = pickLocation(raw);
  const teacher = pickTeacher(raw, parts, !!time || !!location);

  const used = new Set([teacher, location, time, weeks].filter(Boolean) as string[]);
  const titleParts = parts.filter(p => !used.has(p) && !EMPTY_CELL_RE.test(p) && !PERIOD_LABEL_RE.test(p));
  const titleSource = titleParts.join(' ') || parts.filter(p => !used.has(p)).join(' ') || raw;
  let title = titleSource
    // OCR 会把同一门课拆成多个词，中文之间不留空格
    .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/^(课程|科目|内容)[:：]\s*/, '')
    .replace(/(联系人|负责人|导师|教授)\s*[:：].*$/, '')
    .replace(/[，,。；;:：]+$/g, '')
    .trim();
  if (!title) title = raw;

  const note = parts.filter(p => !used.has(p) && !titleParts.includes(p)).join(' ').slice(0, 120) || undefined;
  return {
    title: title.slice(0, 80),
    time,
    location,
    teacher,
    weeks,
    note,
  };
}

function normalizePeriodLabel(raw: string, index: number, previous?: string): string {
  const label = (raw || '').replace(/\s+/g, ' ').trim();
  if (label && /[0-9]/.test(label) && label.length <= 20 && label !== previous) return label;
  return `第${index}节`;
}

function transpose(rows: string[][]): string[][] {
  const width = Math.max(0, ...rows.map(r => r.length));
  return Array.from({ length: width }, (_, c) => rows.map(r => r[c] ?? ''));
}

function normalizeRows(rows: string[][]): string[][] {
  const out = rows.map(r => r.map(c => (c ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim()));
  while (out.length && out[out.length - 1].every(c => !c)) out.pop();
  while (out.length && out[0].every(c => !c)) out.shift();
  return out;
}

/**
 * 解析二维表格（Excel / CSV / OCR 转成的行列）：
 * - 星期在表头（常规）或星期在首列（转置表）
 * - 支持“上午/节次”两列的课表
 * - 合并单元格已被展开成重复内容，连堂课程会落在多行
 */
export function parseScheduleRows(input: string[][], hint?: ScheduleType, rawText?: string): ScheduleData | null {
  let rows = normalizeRows(input);
  if (!rows.length) return null;

  const raw = rawText ?? rows.map(r => r.join('\t')).join('\n');
  const type = inferType(raw, hint);

  const firstColDays = rows.filter(r => dayFromToken(r[0]) !== null).length;
  const maxHeaderDays = Math.max(...rows.map(r => r.filter(c => dayFromToken(c) !== null).length));
  if (firstColDays >= 2 && firstColDays >= maxHeaderDays) rows = transpose(rows);

  const width = Math.max(...rows.map(r => r.length));
  const grid = rows.map(r => Array.from({ length: width }, (_, i) => r[i] ?? ''));

  let headerIndex = -1;
  let bestHeaderScore = 0;
  grid.forEach((row, i) => {
    const days = row.filter(c => dayFromToken(c) !== null).length;
    let score = days;
    if (days === 1) {
      // 只有一天的表头（如“节次 | 星期一”）也接受，但整行必须只有标签
      const labelOnly = row.filter(Boolean).every(c =>
        dayFromToken(c) !== null || PERIOD_LABEL_RE.test(c) || /节次|时间|时段|午别|课次|序号/i.test(c));
      if (!labelOnly) score = 0;
    }
    if (score >= 1 && score > bestHeaderScore) { bestHeaderScore = score; headerIndex = i; }
  });

  const dayColumns: { day: number; col: number }[] = [];
  if (headerIndex >= 0) {
    grid[headerIndex].forEach((cell, col) => {
      const day = dayFromToken(cell);
      if (day) dayColumns.push({ day, col });
    });
  }
  if (!dayColumns.length) {
    const usable = Math.min(7, Math.max(0, width - 1));
    for (let i = 0; i < usable; i++) dayColumns.push({ day: i + 1, col: i + 1 });
  }

  const dayColSet = new Set(dayColumns.map(d => d.col));
  const otherCols = Array.from({ length: width }, (_, c) => c).filter(c => !dayColSet.has(c));
  let periodCol = -1;
  if (headerIndex >= 0) {
    periodCol = otherCols.find(c => /节次|节|时间|时段|午别|课次|序号|period|time/i.test(grid[headerIndex][c] || '')) ?? -1;
  }
  if (periodCol < 0 && otherCols.length) periodCol = otherCols[0];

  const dataStart = headerIndex >= 0 ? headerIndex + 1 : 0;
  const periods: string[] = [];
  const entries: ScheduleEntry[] = [];
  let seq = 0;

  for (let r = dataStart; r < grid.length; r++) {
    const row = grid[r];
    if (row.every(c => !c)) continue;
    const cells = dayColumns.map(d => row[d.col] || '').filter(Boolean);
    if (cells.length) {
      const periodish = cells.filter(c => PERIOD_LABEL_RE.test(c)).length;
      if (periodish >= Math.max(1, Math.ceil(cells.length * 0.6))) continue; // 二级表头
    }
    const labelRaw = periodCol >= 0 ? row[periodCol] : '';
    if (!cells.length && /^(备注|说明|注[:：]|制表|审核|填表)/.test(labelRaw)) break;
    if (!cells.length && !periodCol && !labelRaw) continue;

    const periodNo = periods.length + 1;
    periods.push(normalizePeriodLabel(labelRaw, periodNo, periods[periods.length - 1]));

    for (const d of dayColumns) {
      const parsed = parseCell(row[d.col] || '');
      if (!parsed) continue;
      entries.push({ id: `sch-${Date.now()}-${seq++}`, day: d.day, period: periodNo, ...parsed });
    }
  }

  if (!entries.length) return null;
  return {
    ...DEFAULT_SCHEDULE,
    name: inferName(raw, type),
    type,
    periods: periods.length ? periods : DEFAULT_SCHEDULE.periods,
    entries,
    rawText: raw.slice(0, 20000),
    importedAt: Date.now(),
    parserVersion: 2,
  };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { current += '"'; i++; }
      else quoted = !quoted;
    } else if ((ch === ',' || ch === '，') && !quoted) {
      cells.push(current.trim()); current = '';
    } else current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function rowsFromDelimited(text: string): string[][] | null {
  const lines = text.split('\n').map(l => l.replace(/\u00a0/g, ' ')).filter(l => l.trim());
  if (!lines.length) return null;
  if (lines.some(l => l.includes('\t'))) return lines.map(l => l.split('\t').map(s => s.trim()));
  const commaLines = lines.filter(l => /[,，]/.test(l)).length;
  if (commaLines >= 2 && commaLines >= Math.ceil(lines.length * 0.5)) return lines.map(splitCsvLine);
  const spacedLines = lines.filter(l => /\S\s{2,}\S/.test(l)).length;
  if (spacedLines >= 2) return lines.map(l => l.trim().split(/\s{2,}/).map(s => s.trim()));
  return null;
}

/** 针对 OCR / PDF 纯文本：按“星期”表头的位置切分列 */
function rowsFromPositional(text: string): string[][] | null {
  const lines = text.split('\n').map(l => l.replace(/\u00a0/g, ' ').replace(/\t/g, '    '));
  const headerIndex = lines.findIndex(l => (l.match(DAY_TOKEN_RE) || []).length >= 2);
  if (headerIndex < 0) return null;
  const header = lines[headerIndex];
  const matches = [...header.matchAll(DAY_TOKEN_RE)];
  const starts = matches.map(m => m.index ?? 0);
  const headerCells = [
    header.slice(0, starts[0]).trim(),
    ...matches.map((m, i) => header.slice(m.index, i + 1 < starts.length ? starts[i + 1] : undefined).trim()),
  ];
  const rows: string[][] = [headerCells];

  for (let i = headerIndex + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if ((line.match(DAY_TOKEN_RE) || []).length >= 2) break;
    // 优先按空白分词（OCR 常把同一单元格拆成多词，但列数一致时对齐更准）
    const tokens = line.trim().split(/\s+/);
    let cells: string[];
    if (tokens.length === headerCells.length) {
      cells = tokens;
    } else {
      cells = [line.slice(0, starts[0]).trim()];
      for (let k = 0; k < starts.length; k++) {
        cells.push(line.slice(starts[k], k + 1 < starts.length ? starts[k + 1] : undefined).trim());
      }
      while (cells.length < headerCells.length) cells.push('');
    }
    rows.push(cells);
  }
  return rows.length > 1 ? rows : null;
}

function parseInline(text: string, type: ScheduleType): ScheduleData {
  const entries: ScheduleEntry[] = [];
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  let seq = 0;
  let maxPeriod = 0;

  for (const line of lines) {
    const dayMatch = line.match(DAY_TOKEN_RE);
    if (!dayMatch) continue;
    const day = dayFromToken(dayMatch[0]);
    if (!day) continue;
    const range = line.match(/第?\s*(\d{1,2})\s*(?:[-–~至]\s*(\d{1,2}))?\s*节/);
    const start = range ? Number(range[1]) : 1;
    const end = range && range[2] ? Math.min(Number(range[2]), start + 3) : start;
    const rest = line
      .replace(DAY_TOKEN_RE, ' ')
      .replace(/第?\s*\d{1,2}\s*(?:[-–~至]\s*\d{1,2})?\s*节/g, ' ')
      .trim();
    const parsed = parseCell(rest);
    if (!parsed) continue;
    for (let period = start; period <= end; period++) {
      entries.push({ id: `sch-${Date.now()}-${seq++}`, day, period, ...parsed });
      maxPeriod = Math.max(maxPeriod, period);
    }
  }

  const periods = Array.from({ length: Math.max(maxPeriod, 1) }, (_, i) => `第${i + 1}节`);
  return {
    ...DEFAULT_SCHEDULE,
    name: inferName(text, type),
    type,
    periods: entries.length ? periods : DEFAULT_SCHEDULE.periods,
    entries,
    rawText: text.slice(0, 20000),
    importedAt: Date.now(),
    parserVersion: 2,
  };
}

export function parseScheduleText(text: string, hint?: ScheduleType): ScheduleData {
  const normalized = (text || '').replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n').trim();
  if (!normalized) throw new Error('文件内容为空');
  const type = inferType(normalized, hint);

  const candidates: string[][][] = [];
  const delimited = rowsFromDelimited(normalized);
  if (delimited) candidates.push(delimited);
  const positional = rowsFromPositional(normalized);
  if (positional) candidates.push(positional);

  for (const rows of candidates) {
    const data = parseScheduleRows(rows, hint, normalized);
    if (data) return data;
  }

  const inline = parseInline(normalized, type);
  if (inline.entries.length) return inline;
  throw new Error('未识别出课程：请确认表格包含“周一~周日”表头和节次列，或使用“周一 第1节 课程 地点”这样的行格式');
}
