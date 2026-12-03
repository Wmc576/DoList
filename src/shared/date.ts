export function localToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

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
  if (/下周末|下星期末/.test(text)) return weekdayFor(now, 6, 1);
  match = text.match(/(下个月|下月)\s*(\d{1,2})\s*[日号]?/);
  if (match) {
    const d = new Date(y, m, +match[2]);
    return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  match = text.match(/(\d{1,2})\s*个工作日(?:后|内)?/);
  if (match) {
    const d = new Date(now);
    let left = +match[1];
    while (left > 0) {
      d.setDate(d.getDate() + 1);
      if (d.getDay() !== 0 && d.getDay() !== 6) left--;
    }
    return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  // 英文日期与相对日期（中英混排通知）
  const months: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };
  match = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?/i);
  if (match) {
    const month = months[match[1].toLowerCase()];
    const d = new Date(y, month - 1, +match[2]);
    return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  if (/\btomorrow\b/i.test(text)) { const d = new Date(now); d.setDate(d.getDate() + 1); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
  if (/\btoday\b/i.test(text)) return iso(y, m, now.getDate());
  const weekdays: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
  match = text.match(/\bnext\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
  if (match) return weekdayFor(now, weekdays[match[1].toLowerCase()], 1);
  match = text.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
  if (match) return weekdayFor(now, weekdays[match[1].toLowerCase()], 0);
  return '';
}
