import { describe, it, expect } from 'vitest';
import { nextDueDate, isRecurrenceExpired, recurrenceLabel } from '../src/shared/recurrence';
import { validateBackup, BACKUP_VERSION } from '../src/main/backup-validation';

describe('周期规则 · 每月锚定日', () => {
  it('1 月 31 日不会跳月', () => {
    // 旧实现会得到 2026-03-03 并一路锁死在 3 号
    expect(nextDueDate('2026-01-31', 'monthly')).toBe('2026-02-28');
  });
  it('短月 clamp 后仍回到锚定日', () => {
    expect(nextDueDate('2026-02-28', 'monthly', [], { anchorDay: 31 })).toBe('2026-03-31');
  });
  it('闰年 2 月按 29 天', () => {
    expect(nextDueDate('2028-01-31', 'monthly')).toBe('2028-02-29');
  });
  it('锚定日 30 遇到 2 月', () => {
    expect(nextDueDate('2026-01-30', 'monthly', [], { anchorDay: 30 })).toBe('2026-02-28');
  });
});

describe('周期规则 · 结束日期', () => {
  it('超过结束日期返回空串，表示不再重复', () => {
    expect(nextDueDate('2026-12-01', 'daily', [], { endDate: '2026-12-01' })).toBe('');
    expect(nextDueDate('2026-12-01', 'daily', [], { endDate: '2026-12-05' })).toBe('2026-12-02');
  });
  it('跳过列表叠加结束日期时不会溢出', () => {
    expect(nextDueDate('2026-12-01', 'weekly', ['2026-12-08'], { endDate: '2026-12-10' })).toBe('');
  });
  it('到期判断', () => {
    expect(isRecurrenceExpired('2026-12-31', '2026-12-31')).toBe(false);
    expect(isRecurrenceExpired('2027-01-01', '2026-12-31')).toBe(true);
    expect(isRecurrenceExpired('2027-01-01', undefined)).toBe(false);
  });
  it('非法日期不崩溃', () => {
    expect(nextDueDate('2026-02-31', 'daily')).toBe('');
    expect(nextDueDate('', 'daily')).toBe('');
    expect(nextDueDate('2026-12-01', 'none')).toBe('');
  });
  it('防御异常 interval', () => {
    // 0 视为未设置，回落到默认 2 天
    expect(nextDueDate('2026-12-01', 'everyNDays', [], { interval: 0 })).toBe('2026-12-03');
    // 负数被夹到 1 天，不会倒推
    expect(nextDueDate('2026-12-01', 'everyNDays', [], { interval: -5 })).toBe('2026-12-02');
    expect(nextDueDate('2026-12-01', 'everyNDays', [], { interval: 9999 })).toBe('2054-04-17');
  });
  it('标签仍然正确', () => {
    expect(recurrenceLabel('monthly')).toBe('每月');
    expect(recurrenceLabel('weekday', { weekday: 1 })).toBe('每周一');
  });
});

describe('备份校验', () => {
  it('非对象整体拒绝', () => {
    expect(validateBackup(null).ok).toBe(false);
    expect(validateBackup('x').ok).toBe(false);
    expect(validateBackup([]).ok).toBe(false);
  });
  it('丢弃损坏条目但保留可用条目', () => {
    const r = validateBackup({
      todos: [
        { id: 'a', title: '好的待办', dueDate: '2026-12-01', category: '工作', priority: 'high' },
        { id: 'b', title: '', dueDate: '2026-12-02' },
        { id: 'c', title: '假日期', dueDate: '2026-02-31' },
        'not-an-object',
      ],
    });
    expect(r.ok).toBe(true);
    expect(r.data.todos).toHaveLength(1);
    expect(r.repaired).toBe(3);
    expect(r.data.todos?.[0].title).toBe('好的待办');
  });
  it('重复 id 会被去重成唯一值', () => {
    const r = validateBackup({
      todos: [
        { id: 'same', title: 'A', dueDate: '2026-12-01' },
        { id: 'same', title: 'B', dueDate: '2026-12-02' },
      ],
    });
    const ids = new Set(r.data.todos?.map((t) => t.id));
    expect(ids.size).toBe(2);
  });
  it('拒绝外部覆写 schemaVersion', () => {
    const r = validateBackup({ settings: { schemaVersion: 999, opacity: 5, locale: 'xx-YY' } });
    expect(r.data.settings?.schemaVersion).toBeUndefined();
    expect(r.data.settings?.opacity).toBe(1);
    expect(r.data.settings?.locale).toBe('zh-CN');
  });
  it('高版本备份给出警告但继续', () => {
    const r = validateBackup({ version: BACKUP_VERSION + 3, todos: [] });
    expect(r.warnings.join()).toContain('更高版本');
  });
  it('空对象被判定为无有效数据', () => {
    expect(validateBackup({}).ok).toBe(false);
  });
  it('非法课表条目被过滤', () => {
    const r = validateBackup({ schedule: { entries: [{ day: 99, period: -1, title: '数学' }, { title: '' }] } });
    expect(r.data.schedule?.entries).toHaveLength(1);
    expect(r.data.schedule?.entries[0].day).toBe(7);
    expect(r.data.schedule?.entries[0].period).toBe(1);
  });
});
