import { test, expect } from '@playwright/test';
test('panel renders navigation and today focus', async ({ page }) => {
  await page.addInitScript(() => {
    const noop = () => {};
    (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
      getTodos: async () => [{ id: '1', title: 'E2E 待办', dueDate: '2026-12-01', category: '工作', priority: 'high', done: false, createdAt: 1 }],
      getSettings: async () => ({ locale: 'zh-CN', onboarded: true, backgroundStyle: 'frost', density: 'standard' }),
      getCalendar: async () => ({ name: '测试计划表', weeks: [{ week: 1, startDate: '2026-11-29', endDate: '2026-12-05', note: '' }] }),
      getSchedule: async () => ({ name: '测试课表', type: 'course', periods: ['第1节'], entries: [{ id: 's1', day: 1, period: 1, title: '语文', location: '三楼301' }] }),
      getShiftSchedule: async () => ({ name: '测试排班表', type: 'shift', members: ['张三'], entries: [{ id: 'sh1', employee: '张三', shift: '早班', date: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01` }] }),
      setSchedule: async (s: unknown) => s, setShiftSchedule: async (s: unknown) => s,
      importScheduleFile: async () => null, importShiftFile: async () => null,
      getWeekInfo: async () => ({ week: { week: 1, startDate: '2026-11-29', endDate: '2026-12-05', note: '' }, inSemester: true }),
      getNotifications: async () => [],
      onNavigate: noop, onSettingsChanged: noop, onFocusQuickAdd: noop,
      onShotResult: noop, onShotImage: noop, onShotRealtime: noop,
      onWidgetOpacity: noop, onReminderData: noop,
      setReducedMotion: noop, widgetHover: noop, widgetDragEnd: noop, resizeWidget: noop,
      updateTodo: async (t: unknown) => [t], deleteTodo: async () => [], undoDelete: async () => [],
      completeTodo: async () => [], reorderTodos: async () => [], addTodo: async () => [],
      markNotificationHandled: async () => [], clearNotifications: async () => true,
      exportIcs: async () => true, exportLogs: async () => true, checkForUpdates: async () => 'ok',
      registerSystemReminder: async () => ({ ok: true, message: 'ok' }), unregisterSystemReminder: async () => true,
      ocrImage: async () => '', extractTodos: async () => [],
      importCalendarPdf: async () => null, exportData: async () => true, importData: async () => true,
      widgetScan: async () => null, invokeWechatScreenshot: async () => null,
      shotCommit: noop, shotCancel: noop, reminderDismiss: noop, reminderSnooze: noop,
      windowMinimize: noop, windowClose: noop, openExternal: noop, openPanel: noop,
    };
  });
  await page.goto('/#panel');
  await expect(page.locator('.nav-item').first()).toBeVisible();
  await expect(page.locator('.tab').first()).toContainText('今日聚焦');
  await expect(page.locator('.todo-title').first()).toContainText('E2E 待办');
  await expect(page.locator('.nav-item').filter({ hasText: '课表' })).toBeVisible();
  await expect(page.locator('.nav-item').filter({ hasText: '排班表' })).toBeVisible();
  await page.locator('.nav-item').filter({ hasText: '校历' }).click();
  await expect(page.getByRole('button', { name: '月视图' })).toBeVisible();
  await page.getByRole('button', { name: '月视图' }).click();
  await expect(page.locator('.cal-day').nth(7)).toBeVisible();
  await expect(page.locator('.cal-day-caption').first()).toBeVisible();
  await expect(page.locator('.cal-head h3')).toContainText(new Date().getMonth() + 1 + ' 月');
  await page.getByRole('button', { name: '周视图' }).click();
  await page.locator('.nav-item').filter({ hasText: '课表' }).click();
  await expect(page.locator('.schedule-grid')).toBeVisible();
  await expect(page.locator('.schedule-entry').first()).toContainText('语文');
  await expect(page.locator('.content-header h2')).toContainText('测试课表');
  await page.locator('.nav-item').filter({ hasText: '排班表' }).click();
  await expect(page.locator('.shift-table')).toBeVisible();
  await expect(page.locator('.content-header h2')).toContainText('测试排班表');
  await page.locator('.nav-item').filter({ hasText: '智能录入' }).click();
  await expect(page.getByRole('button', { name: '开始识别' })).toBeVisible();
  await expect(page.getByRole('button', { name: /语音|录音/ })).toHaveCount(0);
});
