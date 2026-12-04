import { Solar } from 'lunar-javascript';

export interface CalendarDayInfo {
  /** 日期格下方的小字：农历 / 节日 / 节气 / 法定假日 */
  caption: string;
  festival?: string;
  holiday?: boolean;
  term?: string;
}

/** 常见法定假日区间（按年配置），用于月视图显示“休”标记 */
const HOLIDAY_RANGES: { name: string; from: string; to: string }[] = [
  { name: '元旦', from: '01-01', to: '01-03' },
  { name: '春节', from: '02-15', to: '02-23' },
  { name: '清明', from: '04-04', to: '04-06' },
  { name: '劳动节', from: '05-01', to: '05-05' },
  { name: '端午', from: '06-19', to: '06-21' },
  { name: '中秋', from: '09-25', to: '09-27' },
  { name: '国庆', from: '10-01', to: '10-07' },
];

function key(date: Date): string {
  return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function calendarDayInfo(date: Date): CalendarDayInfo {
  const solar = Solar.fromYmd(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const lunar = solar.getLunar();
  const festival = solar.getFestivals()[0] || lunar.getFestivals()[0];
  const term = lunar.getJieQi() || undefined;
  const holidayKey = key(date);
  const inHoliday = HOLIDAY_RANGES.find(h => holidayKey >= h.from && holidayKey <= h.to);

  const caption = festival || term || (inHoliday ? '休' : lunar.getDay() === 1
    ? `${lunar.getMonthInChinese()}月`
    : lunar.getDayInChinese());

  return { caption, festival, holiday: !!inHoliday || !!festival, term };
}
