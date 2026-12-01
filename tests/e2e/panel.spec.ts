import { test, expect } from '@playwright/test';
test('panel renders navigation and today focus', async ({ page }) => {
  await page.addInitScript(() => {
    const noop = () => {};
    (window as any).electronAPI = {
      getTodos: async () => [{ id: '1', title: 'E2E 待办', dueDate: '2026-12-01', category: '教务', priority: 'high', done: false, createdAt: 1 }],
      getSettings: async () => ({ locale: 'zh-CN', onboarded: true, backgroundStyle: 'frost', density: 'standard' }),
      getCalendar: async () => ({ name: '测试校历', weeks: [{ week: 1, startDate: '2026-11-29', endDate: '2026-12-05', note: '' }] }),
      getWeekInfo: async () => ({ week: { week: 1, startDate: '2026-11-29', endDate: '2026-12-05', note: '' }, inSemester: true }),
      getNotifications: async () => [],
      onNavigate: noop, onSettingsChanged: noop, onFocusQuickAdd: noop,
      onShotResult: noop, onShotImage: noop, onShotRealtime: noop,
      onWidgetOpacity: noop, onReminderData: noop,
      setReducedMotion: noop, widgetHover: noop, widgetDragEnd: noop, resizeWidget: noop,
      updateTodo: async (t: any) => [t], deleteTodo: async () => [], undoDelete: async () => [],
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
});
