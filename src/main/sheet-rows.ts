import * as XLSX from 'xlsx';

/**
 * 把工作表转成 TSV。
 * Excel 的合并单元格只会把内容留在左上角，这里按 !merges 展开，
 * 否则导出的课表会出现大片空洞（连堂课程、合并的节次列都会丢）。
 */
export function sheetToTsv(sheet: XLSX.WorkSheet): string {
  const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
    header: 1, raw: false, defval: '', blankrows: true,
  }) as unknown as string[][];
  const matrix = rows.map(row => (Array.isArray(row) ? row.map(v => (v == null ? '' : String(v))) : []));
  const merges = (sheet['!merges'] || []) as XLSX.Range[];
  for (const merge of merges) {
    const top = matrix[merge.s.r]?.[merge.s.c];
    if (top == null || top === '') continue;
    for (let r = merge.s.r; r <= merge.e.r; r++) {
      if (!matrix[r]) matrix[r] = [];
      for (let c = merge.s.c; c <= merge.e.c; c++) matrix[r][c] = top;
    }
  }
  return matrix
    .filter(row => row.some(v => v && v.trim()))
    .map(row => row.map(v => (v || '').replace(/[\t\r\n]+/g, ' ').trim()).join('\t'))
    .join('\n');
}
