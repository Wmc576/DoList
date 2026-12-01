export function weekdayFor(now: Date, target: number, nextWeek: number): string {
  const d = new Date(now);
  const cur = d.getDay();
  const mondayOffset = (cur + 6) % 7;
  d.setDate(d.getDate() - mondayOffset + (nextWeek ? 7 : 0) + (target === 0 ? 6 : target - 1));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function resolveDate(text: string, now = new Date()): string {
  const y = now.getFullYear(), m = now.getMonth() + 1;
  const iso = (yy: number, mm: number, dd: number) =>
    `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;

  let match = text.match(/(20\d{2})\s*[年\/\-]\s*(\d{1,2})\s*[月\/\-]\s*(\d{1,2})\s*日?/);
  if (match) return iso(+match[1], +match[2], +match[3]);

  match = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (match) {
    const month = +match[1], day = +match[2];
    return iso((m - month) > 6 ? y + 1 : y, month, day);
  }

  match = text.match(/(\d{1,2})\s*[\/\-]\s*(\d{1,2})(?!\s*[\/\-])/);
  if (match) {
    const month = +match[1], day = +match[2];
    return iso((m - month) > 6 ? y + 1 : y, month, day);
  }

  const rel: Record<string, number> = { '今天': 0, '今日': 0, '明天': 1, '明日': 1, '后天': 2, '大后天': 3 };
  for (const key of Object.keys(rel)) {
    if (text.includes(key)) {
      const d = new Date(now); d.setDate(d.getDate() + rel[key]);
      return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
    }
  }
  if (/下周一|下星期一/.test(text)) return weekdayFor(now, 1, 1);
  if (/下周二|下星期二/.test(text)) return weekdayFor(now, 2, 1);
  if (/下周三|下星期三/.test(text)) return weekdayFor(now, 3, 1);
  if (/下周四|下星期四/.test(text)) return weekdayFor(now, 4, 1);
  if (/下周五|下星期五/.test(text)) return weekdayFor(now, 5, 1);
  const wd = text.match(/[本这]?周([一二三四五六日天])/);
  if (wd) {
    const map: Record<string, number> = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0 };
    return weekdayFor(now, map[wd[1]], 0);
  }
  if (/月底|月末/.test(text)) {
    const d = new Date(y, m, 0); return iso(y, m, d.getDate());
  }
  return '';
}
