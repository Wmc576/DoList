import type { CalendarData } from './types';

// 通用示例周期数据，可手动修改或通过“计划表”导入替换
export const DEFAULT_CALENDAR: CalendarData = {
  name: '2026 年度计划',
  weeks: [
    { week: 1, startDate: '2026-08-30', endDate: '2026-09-05', note: '项目启动与准备' },
    { week: 2, startDate: '2026-09-06', endDate: '2026-09-12', note: '' },
    { week: 3, startDate: '2026-09-13', endDate: '2026-09-19', note: '' },
    { week: 4, startDate: '2026-09-20', endDate: '2026-09-26', note: '阶段复盘' },
    { week: 5, startDate: '2026-09-27', endDate: '2026-10-03', note: '假期安排' },
    { week: 6, startDate: '2026-10-04', endDate: '2026-10-10', note: '' },
    { week: 7, startDate: '2026-10-11', endDate: '2026-10-17', note: '补充计划' },
    { week: 8, startDate: '2026-10-18', endDate: '2026-10-24', note: '团队活动' },
    { week: 9, startDate: '2026-10-25', endDate: '2026-10-31', note: '' },
    { week: 10, startDate: '2026-11-01', endDate: '2026-11-07', note: '阶段检查' },
    { week: 11, startDate: '2026-11-08', endDate: '2026-11-14', note: '' },
    { week: 12, startDate: '2026-11-15', endDate: '2026-11-21', note: '' },
    { week: 13, startDate: '2026-11-22', endDate: '2026-11-28', note: '' },
    { week: 14, startDate: '2026-11-29', endDate: '2026-12-05', note: '阶段测评' },
    { week: 15, startDate: '2026-12-06', endDate: '2026-12-12', note: '' },
    { week: 16, startDate: '2026-12-13', endDate: '2026-12-19', note: '' },
    { week: 17, startDate: '2026-12-20', endDate: '2026-12-26', note: '' },
    { week: 18, startDate: '2026-12-27', endDate: '2027-01-02', note: '年度收尾' },
    { week: 19, startDate: '2027-01-03', endDate: '2027-01-09', note: '' },
    { week: 20, startDate: '2027-01-10', endDate: '2027-01-16', note: '' },
    { week: 21, startDate: '2027-01-17', endDate: '2027-01-23', note: '' },
  ],
};
