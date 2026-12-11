import type { ShiftData, ShiftEntry } from './types';
import { normalizeInputText } from './text-normalize';

const DEFAULT_NAME = '我的排班表';

/** 班次关键词：用于区分“班次”和“人名” */
const SHIFT_TOKEN = /早班|中班|晚班|夜班|白班|行政班|长白班|休息|休假|调休|年假|事假|病假|旷工|培训|出差|早|中|晚|夜|休|[A-Da-d]\s*班|班次/;
const IGNORE_ROW = /^(合计|总计|小计|备注|说明|统计|备注[:：]|制表|审核|批准|填表|注[:：])/;
const HEADER_WORD = /^(姓名|成员|员工|人员|名字|日期|时间|班次|星期|周[一二三四五六日天]|备注|序号|编号|No\.?)$/i;

interface Ctx { year: number; month: number }

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;
const daysInMonth = (y: number, m: number) => new Date(y, m, 0).getDate();

/** 解析完整日期：2026-12-01 / 2026/12/1 / 2026年12月1日 / 12-01 / 12月1日 / 12/1 */
function fullDateOf(token: string, ctx: Ctx): string | null {
  const raw = (token || '').trim();
  if (!raw) return null;
  let m = raw.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = raw.match(/(?:^|[^\d])(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:\s*日)?(?:[^\d]|$)/);
  if (m) return validDate(ctx.year, +m[1], +m[2]);
  return null;
}

function validDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (d > daysInMonth(y, m)) return null;
  return ymd(y, m, d);
}

/** 纯日号：1 ~ 31 */
function dayOf(token: string): number | null {
  const raw = (token || '').trim();
  const m = raw.match(/^(\d{1,2})\s*日?$/);
  if (!m) return null;
  const n = +m[1];
  return n >= 1 && n <= 31 ? n : null;
}

/** 任意日期标记：完整日期或“1日/1号”这样的日号 */
function dateToken(token: string, ctx: Ctx): string | null {
  return fullDateOf(token, ctx);
}

function looksLikeName(cell: string): boolean {
  const raw = (cell || '').trim();
  if (!raw) return false;
  if (HEADER_WORD.test(raw)) return false;
  if (SHIFT_TOKEN.test(raw) && raw.length <= 4) return false;
  if (/^\d+([.、)]\s*\d+)?$/.test(raw)) return false;
  return /[\u4e00-\u9fa5A-Za-z]/.test(raw);
}

/** 去掉“1 张三”“1.张三”“01、张三”里的序号 */
function cleanName(cell: string): string {
  let raw = (cell || '').replace(/\s+/g, ' ').trim();
  raw = raw.replace(/^\d{1,3}\s*[.、,，:：)-]\s*/, '');
  raw = raw.replace(/^[（(]\d+[)）]\s*/, '');
  return raw.trim();
}

/** 按行切分单元格：制表符 > 逗号 > 两个以上空格 > 单空格（仅当能切出 ≥4 段） */
function rowsFromText(text: string): string[][] {
  const out: string[][] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) continue;
    let cells: string[];
    if (line.includes('\t')) cells = line.split('\t');
    else if (/[,，]/.test(line)) cells = line.split(/[,，]/);
    else if (/\s{2,}/.test(line)) cells = line.split(/\s{2,}/);
    else {
      const parts = line.trim().split(/\s+/);
      cells = parts.length >= 4 ? parts : [line];
    }
    const trimmed = cells.map(c => c.trim());
    if (trimmed.some(c => c)) out.push(trimmed);
  }
  return out;
}

/** 从表格标题里推断年月，例如“2026年12月排班表”“12月排班”“2026-12 排班” */
function inferMonth(rows: string[][], now: Date): Ctx {
  for (const row of rows.slice(0, 6)) {
    const text = row.join(' ');
    let m = text.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*(?:月|[-/.])/);
    if (m && +m[2] >= 1 && +m[2] <= 12) return { year: +m[1], month: +m[2] };
    m = text.match(/(?<!\d)(\d{1,2})\s*月/);
    if (m && +m[1] >= 1 && +m[1] <= 12) return { year: now.getFullYear(), month: +m[1] };
  }
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function extractTime(cell: string): string | undefined {
  const m = (cell || '').match(/\d{1,2}[:：]\d{2}\s*[-–~至—]\s*\d{1,2}[:：]\d{2}/);
  if (m) return m[0].replace(/\s/g, '').replace(/：/g, ':');
  return undefined;
}

function shiftCodeOf(cell: string): string {
  const raw = (cell || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const m = raw.match(/^(早班|中班|晚班|夜班|白班|行政班|长白班|休息|休假|调休|年假|事假|病假|旷工|培训|出差|[A-Da-d]\s*班|早|中|晚|夜|休)/);
  if (m) return m[1].replace(/\s/g, '');
  // 带时间的：取时间前的文字，或直接用时间
  const time = extractTime(raw);
  if (time) {
    const label = raw.slice(0, raw.indexOf(time)).trim();
    return label || time;
  }
  return raw.slice(0, 8);
}

interface Draft { date: string; employee: string; cell: string }

function build(drafts: Draft[], rawText: string, name: string): ShiftData {
  const seen = new Set<string>();
  const entries: ShiftEntry[] = [];
  let index = 0;
  for (const d of drafts) {
    const employee = cleanName(d.employee);
    const cell = (d.cell || '').trim();
    if (!d.date || !employee || !cell) continue;
    if (IGNORE_ROW.test(employee)) continue;
    if (/^(休|休息|休假|调休)$/.test(cell) === false && !cell) continue;
    const key = `${d.date}|${employee}`;
    if (seen.has(key)) continue;
    const code = shiftCodeOf(cell);
    if (!code) continue;
    seen.add(key);
    const time = extractTime(cell);
    entries.push({
      id: `shift-${Date.now()}-${index++}`,
      date: d.date,
      employee,
      shift: code,
      time,
      note: cell.length > code.length ? cell.slice(0, 80) : undefined,
    });
  }
  const members = [...new Set(entries.map(e => e.employee))];
  entries.sort((a, b) => a.date.localeCompare(b.date) || members.indexOf(a.employee) - members.indexOf(b.employee));
  return {
    name: name || DEFAULT_NAME,
    type: 'shift',
    members,
    entries,
    rawText: rawText.slice(0, 20000),
    importedAt: Date.now(),
    parserVersion: 2,
  };
}

/** 表头行：一行里含最多的完整日期 */
function findDateRow(rows: string[][], ctx: Ctx): { index: number; dates: (string | null)[] } {
  let best = { index: -1, score: 0 };
  rows.forEach((row, i) => {
    const score = row.filter(cell => dateToken(cell, ctx)).length;
    if (score > best.score) best = { index: i, score };
  });
  if (best.index < 0 || best.score < 3) return { index: -1, dates: [] };
  return { index: best.index, dates: rows[best.index].map(c => dateToken(c, ctx)) };
}

/** 转置表：某一列纵向排满了日期 */
function findDateColumn(rows: string[][], ctx: Ctx): { col: number; firstRow: number; score: number } {
  const width = Math.max(...rows.map(r => r.length), 0);
  let best = { col: -1, firstRow: -1, score: 0 };
  for (let c = 0; c < Math.min(width, 3); c++) {
    const hits: number[] = [];
    rows.forEach((row, i) => { if (dateToken(row[c] || '', ctx)) hits.push(i); });
    if (hits.length > best.score) best = { col: c, firstRow: hits[0], score: hits.length };
  }
  return best.score >= 3 ? best : { col: -1, firstRow: -1, score: 0 };
}

/** 月份网格：表头是一串 1..31 的日号 */
function findDayRow(rows: string[][]): { index: number; firstCol: number; days: (number | null)[]; score: number } {
  let best = { index: -1, firstCol: 0, days: [] as (number | null)[], score: 0 };
  rows.forEach((row, i) => {
    const days = row.map(c => dayOf(c));
    const nums = days.filter((d): d is number => d !== null);
    const score = nums.length;
    // 日号必须严格递增，避免把「人数/金额」这类数字行当成日期表头
    const ascending = nums.every((d, i) => i === 0 || d > nums[i - 1]);
    // 短表头（不足 8 天）要额外确认：下面的格子得是班次文字，而不是金额/数字
    let textual = 0;
    if (score >= 4 && score < 8 && ascending && nums[0] <= 3) {
      for (let r2 = i + 1; r2 < rows.length; r2++) {
        for (let c2 = 0; c2 < days.length; c2++) {
          if (days[c2] === null) continue;
          const v = (rows[r2][c2] || '').trim();
          if (v && !/^-?\d+([.,]\d+)?$/.test(v)) textual++;
        }
      }
    }
    const enough = score >= 8 || (score >= 4 && ascending && nums[0] <= 3 && textual >= score);
    if (score > best.score && enough) {
      const firstCol = days.findIndex(d => d !== null);
      best = { index: i, firstCol: Math.max(0, firstCol), days, score };
    }
  });
  return best;
}

/** 从“序号/姓名/部门”这类前置列里取出人名 */
function pickEmployee(cells: string[], nameCols: number[], ctx: Ctx): string {
  const cands = nameCols
    .map(i => (cells[i] || '').trim())
    .filter(c => c && !dateToken(c, ctx) && dayOf(c) === null);
  if (!cands.length) return '';
  const named = cands.filter(looksLikeName);
  const pick = named.length ? named[named.length - 1] : cands[cands.length - 1];
  return cleanName(pick);
}

export function parseShiftText(text: string, now = new Date(), name = ''): ShiftData {
  const normalized = normalizeInputText(text);
  const rows = rowsFromText(normalized);
  if (!rows.length) return build([], normalized, name);

  const ctx = inferMonth(rows, now);
  const drafts: Draft[] = [];
  /** 员工名可能为空（合并单元格），先记账再回填 */
  const pending: { row: string[]; employee: string; startCol: number; dates: (string | null)[] }[] = [];
  const flushPending = () => {
    const named = pending.map(p => p.employee).filter(Boolean);
    const fallback = named.length === 1 ? named[0] : '';
    for (let i = 0; i < pending.length; i++) {
      const item = pending[i];
      let employee = item.employee;
      if (!employee) {
        const prev = pending.slice(0, i).reverse().find(x => x.employee);
        const next = pending.slice(i + 1).find(x => x.employee);
        employee = prev?.employee || next?.employee || fallback;
      }
      if (!employee || !looksLikeName(employee)) continue;
      for (let c = item.startCol; c < item.row.length; c++) {
        const date = item.dates[c];
        if (!date) continue;
        drafts.push({ date, employee, cell: item.row[c] || '' });
      }
    }
    pending.length = 0;
  };
  const maxDay = daysInMonth(ctx.year, ctx.month);
  const monthBase = ymd(ctx.year, ctx.month, 1).slice(0, 8);

  // ── 1. 月份网格：表头是 1..31 的日号 ──
  const dayRow = findDayRow(rows);
  if (dayRow.index >= 0) {
    const nameCols = Array.from({ length: dayRow.firstCol }, (_, i) => i);
    for (let r = dayRow.index + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row.some(c => c)) continue;
      const candidate = pickEmployee(row, nameCols, ctx);
      if (candidate && IGNORE_ROW.test(candidate)) continue;
      pending.push({ row, employee: candidate, startCol: dayRow.firstCol, dates: dayRow.days.map(d => (d && d <= maxDay ? `${monthBase}${pad2(d)}` : null)) });
    }
  }

  if (pending.length) flushPending();

  // ── 2. 表头是完整日期：员工为行（编号/姓名 等前置列） ──
  if (!drafts.length) {
    const dateRow = findDateRow(rows, ctx);
    if (dateRow.index >= 0) {
      const firstDateCol = dateRow.dates.findIndex(Boolean);
      const nameCols = Array.from({ length: Math.max(0, firstDateCol) }, (_, i) => i);
      for (let r = dateRow.index + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row.some(c => c)) continue;
        if (dateToken(row[0] || '', ctx)) continue; // 日期在首列 → 转置/长表
        const candidate = pickEmployee(row, nameCols, ctx);
        if (candidate && IGNORE_ROW.test(candidate)) continue;
        pending.push({ row, employee: candidate, startCol: firstDateCol, dates: dateRow.dates });
      }
    }
  }

  if (pending.length) flushPending();

  // ── 3. 转置表：员工在表头、日期在首列 ──
  if (!drafts.length) {
    const dateCol = findDateColumn(rows, ctx);
    if (dateCol.col >= 0) {
      // 表头：日期列上方最近的有内容行
      let headerRow = -1;
      for (let r = dateCol.firstRow - 1; r >= 0; r--) {
        if (rows[r].some((c, i) => i !== dateCol.col && c && !dateToken(c, ctx))) { headerRow = r; break; }
      }
      const employees = headerRow >= 0
        ? rows[headerRow].map((c, i) => (i === dateCol.col ? '' : cleanName(c)))
        : [];
      for (let r = Math.max(0, dateCol.firstRow); r < rows.length; r++) {
        const date = dateToken(rows[r][dateCol.col] || '', ctx);
        if (!date) continue;
        for (let c = 0; c < rows[r].length; c++) {
          if (c === dateCol.col) continue;
          const who = employees[c] || '';
          if (!who || who.length > 12 || !looksLikeName(who)) continue;
          drafts.push({ date, employee: who, cell: rows[r][c] || '' });
        }
      }
    }
  }

  // ── 4. 长表：日期 / 成员 / 班次 ──
  if (!drafts.length) {
    for (const row of rows) {
      const dateAt = row.findIndex(cell => dateToken(cell, ctx));
      const date = dateAt >= 0 ? dateToken(row[dateAt], ctx) : null;
      if (!date) continue;
      const rest = row.map((cell, i) => ({ cell, i })).filter(o => o.i !== dateAt && o.cell);
      if (!rest.length) continue;
      const nameAt = rest.findIndex(o => looksLikeName(o.cell) && !SHIFT_TOKEN.test(o.cell));
      const employee = nameAt >= 0 ? cleanName(rest[nameAt].cell) : '';
      const cell = rest.filter((_, i) => i !== nameAt).map(o => o.cell).join(' ') || rest.map(o => o.cell).join(' ');
      if (!employee || !cell.trim()) continue;
      drafts.push({ date, employee, cell });
    }
  }

  return build(drafts, normalized, name);
}

/**
 * 判断本地规则解析的结果是否可信。
 * 排班表出问题时通常不是「零结果」，而是「只有零星几行」或「把序号当成了姓名」——
 * 这两种情况都应该交给 AI 重解析。
 */
export function looksUnreliableShift(data: { members: string[]; entries: { employee: string; shift: string }[] }, text: string): boolean {
  if (!data.entries.length) return true;
  // 成员名全是数字/单字符，说明抓错了列
  const bogusMembers = data.members.filter(m => !m || /^\d+$/.test(m) || m.length < 2);
  if (bogusMembers.length === data.members.length) return true;
  // 单元格数量远多于识别结果，说明大部分格没读出来
  const cells = text.split(/[\t\r\n,，]+/).filter(t => t.trim().length > 0).length;
  if (cells > 12 && data.entries.length * 6 < cells) return true;
  return false;
}

/** 课表同理：条目数相对表格规模太少就认为没读全 */
export function looksUnreliableCourse(data: { entries: unknown[] }, text: string): boolean {
  if (!data.entries.length) return true;
  const cells = text.split(/[\t\r\n,，]+/).filter(t => t.trim().length > 0).length;
  if (cells > 20 && data.entries.length * 10 < cells) return true;
  return false;
}
