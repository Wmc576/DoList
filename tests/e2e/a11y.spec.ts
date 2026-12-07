import { test, expect, type Page } from '@playwright/test';

const MOCK = () => {
  const noop = () => {};
  (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
    getTodos: async () => [
      { id: '1', title: '提交本月方案', dueDate: '2026-12-01', category: '工作', priority: 'high', done: false, createdAt: 1 },
    ],
    getSettings: async () => ({ locale: 'zh-CN', onboarded: true, backgroundStyle: 'frost', density: 'standard' }),
    getCalendar: async () => ({ name: '测试计划表', weeks: [{ week: 1, startDate: '2026-11-29', endDate: '2026-12-05', note: '', goal: '' }] }),
    getSchedule: async () => ({ name: '测试课表', type: 'course', periods: ['第1节'], entries: [{ id: 's1', day: 1, period: 1, title: '语文', location: '三楼301' }] }),
    getShiftSchedule: async () => ({ name: '测试排班表', type: 'shift', members: ['张三'], entries: [] }),
    getWeekInfo: async () => ({ week: { week: 1, startDate: '2026-11-29', endDate: '2026-12-05', note: '' }, inSemester: true }),
    getNotifications: async () => [],
    setSchedule: async (s: unknown) => s, setShiftSchedule: async (s: unknown) => s,
    importScheduleFile: async () => null, importShiftFile: async () => null,
    onNavigate: noop, onSettingsChanged: noop, onFocusQuickAdd: noop,
    onShotResult: noop, onShotImage: noop, onShotRealtime: noop,
    onWidgetOpacity: noop, onReminderData: noop,
    setReducedMotion: noop, widgetHover: noop, widgetDragEnd: noop, resizeWidget: noop,
    updateTodo: async (t: unknown) => [t], deleteTodo: async () => [], undoDelete: async () => [],
    completeTodo: async () => [], reorderTodos: async () => [],
    addTodo: async () => [], addTodos: async () => 0,
    markNotificationHandled: async () => [], clearNotifications: async () => true,
    exportIcs: async () => true, exportLogs: async () => true, checkForUpdates: async () => 'ok',
    registerSystemReminder: async () => ({ ok: true, message: 'ok' }), unregisterSystemReminder: async () => true,
    ocrImage: async () => '', extractTodos: async () => [],
    importCalendarPdf: async () => null, exportData: async () => true,
    importData: async () => ({ applied: ['待办'], repaired: 1, warnings: ['已跳过 1 条格式异常的待办'] }),
    widgetScan: async () => null, invokeWechatScreenshot: async () => null,
    shotCommit: noop, shotCancel: noop, reminderDismiss: noop, reminderSnooze: noop,
    windowMinimize: noop, windowClose: noop, openExternal: noop, openPanel: noop,
    uninstallApp: async () => true, setCalendar: async (c: unknown) => c,
    updateCalendarWeek: async (w: unknown) => w, getWidgetPosition: async () => ({ x: 0, y: 0 }),
    setWidgetExpanded: noop, saveWidgetPosition: noop, setWidgetPosition: noop, widgetOpacity: noop,
  };
};

async function boot(page: Page) {
  await page.addInitScript(MOCK);
  await page.goto('/#panel');
  await expect(page.locator('.nav-item').first()).toBeVisible();
}

test('所有可见文字不小于 10px，主按钮热区不小于 24px', async ({ page }) => {
  await boot(page);
  const views = ['待办事项', '效率视图', '课表', '排班表', '提醒历史', '设置'];
  const tooSmall: string[] = [];
  const badTargets: string[] = [];

  for (const label of views) {
    const nav = page.locator('.nav-item').filter({ hasText: label }).first();
    if ((await nav.count()) === 0) continue;
    await nav.click();
    await page.waitForTimeout(120);
    const report = await page.evaluate(() => {
      const small: string[] = [];
      const targets: string[] = [];
      const walk = document.querySelectorAll<HTMLElement>('.content *');
      for (const el of Array.from(walk)) {
        const text = (el.textContent || '').trim();
        if (!text || el.children.length > 0) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const size = parseFloat(cs.fontSize);
        if (size < 10) small.push(`${el.className || el.tagName}:${size}px`);
      }
      for (const btn of Array.from(document.querySelectorAll<HTMLElement>('.content button'))) {
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.height < 24 || r.width < 20) {
          targets.push(`${(btn.textContent || btn.getAttribute('aria-label') || btn.className).trim().slice(0, 12)}=${Math.round(r.width)}x${Math.round(r.height)}`);
        }
      }
      return { small, targets };
    });
    tooSmall.push(...report.small.map((s) => `${label}/${s}`));
    badTargets.push(...report.targets.map((s) => `${label}/${s}`));
  }

  console.log('字号过小:', tooSmall.slice(0, 20).join(', ') || '无');
  console.log('热区过小:', badTargets.slice(0, 20).join(', ') || '无');
  expect(tooSmall, '存在小于 10px 的文字').toEqual([]);
  expect(badTargets, '存在小于 24px 高的按钮').toEqual([]);
});

test('弹窗具备焦点陷阱与可访问名称', async ({ page }) => {
  await boot(page);
  await page.locator('.nav-item').filter({ hasText: '卸载软件' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-labelledby', 'confirm-title');
  // 默认焦点应落在弹窗内部
  expect(await page.evaluate(() => !!document.activeElement?.closest('.confirm-card'))).toBe(true);
  // Esc 关闭
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('卸载确认提供「保留数据」与「删除全部数据」两种选择', async ({ page }) => {
  await boot(page);
  await page.locator('.nav-item').filter({ hasText: '卸载软件' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByRole('button', { name: /保留数据/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /删除全部数据/ })).toBeVisible();
});

test('设置页暴露每周/临界提醒的可配置时间', async ({ page }) => {
  await boot(page);
  await page.locator('.nav-item').filter({ hasText: '设置' }).click();
  const reminderGroup = page.locator('.settings-group-head').filter({ hasText: '提醒' }).first();
  if ((await reminderGroup.count()) > 0) await reminderGroup.click();
  await expect(page.getByLabel('每周提醒时间')).toHaveCount(1);
  await expect(page.getByLabel('临界提醒时间')).toHaveCount(1);
});
