import type { CalendarData } from './types';

// 数据来自 校历.pdf：浙江省机电技师学院 2026学年第一学期（信息技术系）
export const DEFAULT_CALENDAR: CalendarData = {
  name: '2026学年第一学期校历',
  weeks: [
    { week: 1, startDate: '2026-08-30', endDate: '2026-09-05', note: '教职工9/4前回校报到；新生9/5报到、9/5-12军训、9/17正式上课；老生9/14报到、9/15正式上课' },
    { week: 2, startDate: '2026-09-06', endDate: '2026-09-12', note: '' },
    { week: 3, startDate: '2026-09-13', endDate: '2026-09-19', note: '' },
    { week: 4, startDate: '2026-09-20', endDate: '2026-09-26', note: '9/25-9/27 中秋节放假' },
    { week: 5, startDate: '2026-09-27', endDate: '2026-10-03', note: '10/1-10/7 国庆节放假；9/20补10/6的课、10/10补10/7的课；9/28-10/9 单元测试（一）' },
    { week: 6, startDate: '2026-10-04', endDate: '2026-10-10', note: '' },
    { week: 7, startDate: '2026-10-11', endDate: '2026-10-17', note: '学期补考周' },
    { week: 8, startDate: '2026-10-18', endDate: '2026-10-24', note: '10/21-10/23 校运动会' },
    { week: 9, startDate: '2026-10-25', endDate: '2026-10-31', note: '' },
    { week: 10, startDate: '2026-11-01', endDate: '2026-11-07', note: '期中考试周' },
    { week: 11, startDate: '2026-11-08', endDate: '2026-11-14', note: '11/13、11/16、11/17 秋假' },
    { week: 12, startDate: '2026-11-15', endDate: '2026-11-21', note: '' },
    { week: 13, startDate: '2026-11-22', endDate: '2026-11-28', note: '' },
    { week: 14, startDate: '2026-11-29', endDate: '2026-12-05', note: '单元测试（二）' },
    { week: 15, startDate: '2026-12-06', endDate: '2026-12-12', note: '' },
    { week: 16, startDate: '2026-12-13', endDate: '2026-12-19', note: '' },
    { week: 17, startDate: '2026-12-20', endDate: '2026-12-26', note: '' },
    { week: 18, startDate: '2026-12-27', endDate: '2027-01-02', note: '技能期末考试周；1/1-1/3 元旦放假' },
    { week: 19, startDate: '2027-01-03', endDate: '2027-01-09', note: '理论期末考试周' },
    { week: 20, startDate: '2027-01-10', endDate: '2027-01-16', note: '期末工作' },
    { week: 21, startDate: '2027-01-17', endDate: '2027-01-23', note: '休业式' },
  ],
};
