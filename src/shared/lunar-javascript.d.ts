declare module 'lunar-javascript' {
  export interface LunarDate {
    getMonth(): number;
    getDay(): number;
    getMonthInChinese(): string;
    getDayInChinese(): string;
    getFestivals(): string[];
    getJieQi(): string;
  }
  export interface SolarDate {
    getLunar(): LunarDate;
    getFestivals(): string[];
    toYmd(): string;
  }
  export const Solar: {
    fromYmd(year: number, month: number, day: number): SolarDate;
  };
}
