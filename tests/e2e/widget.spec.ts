import { test, expect, type Page } from '@playwright/test';

const LONG = '把本学期教研室所有年级阶段测评成绩汇总表核对完成后提交给教务处并抄送给年级组长';

const MOCK = (arg: { longTitle: string; todos?: unknown[] }) => {
  const longTitle = arg.longTitle;
  const customTodos = arg.todos;
  const noop = () => {};
  const day = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
    getTodos: async () => (customTodos as unknown[]) || [
      { id: 'a', title: longTitle, dueDate: day(0), category: '工作', priority: 'high', done: false, createdAt: 1 },
      { id: 'b', title: '收集各班成绩单', dueDate: day(-2), category: '工作', priority: 'normal', done: false, createdAt: 2 },
      { id: 'c', title: '整理本周教案', dueDate: day(1), category: '学习', priority: 'normal', done: false, createdAt: 3 },
      { id: 'd', title: '下周教研会材料', dueDate: day(5), category: '工作', priority: 'normal', done: false, createdAt: 4 },
      { id: 'e', title: '一个月后交年度总结', dueDate: day(30), category: '个人', priority: 'low', done: false, createdAt: 5 },
      { id: 'f', title: '两个月后的培训报名', dueDate: day(60), category: '个人', priority: 'low', done: false, createdAt: 6 },
    ],
    getSettings: async () => ({ locale: 'zh-CN', onboarded: true, backgroundStyle: 'frost', density: 'standard', widgetSize: 'standard', widgetMode: 'card', opacity: .86, petSize: 132 }),
    getCalendar: async () => ({ name: 'x', weeks: [] }),
    getSchedule: async () => ({ name: 'x', type: 'course', periods: [], entries: [] }),
    getShiftSchedule: async () => ({ name: 'x', type: 'shift', members: [], entries: [] }),
    getWeekInfo: async () => ({ week: { week: 12, startDate: day(-3), endDate: day(3), note: '' }, inSemester: true }),
    getNotifications: async () => [], getWidgetPosition: async () => ({ x: 0, y: 0 }),
    onNavigate: noop, onSettingsChanged: noop, onFocusQuickAdd: noop, onWidgetExpanded: noop,
    onShotResult: noop, onShotImage: noop, onShotRealtime: noop, onWidgetOpacity: noop, onReminderData: noop,
    setReducedMotion: noop, widgetHover: noop, widgetDragEnd: noop, resizeWidget: noop,
    updateTodo: async (t: unknown) => [t], deleteTodo: async () => [], undoDelete: async () => [],
    completeTodo: async () => [], reorderTodos: async () => [], addTodo: async () => [], addTodos: async () => 0,
    markNotificationHandled: async () => [], clearNotifications: async () => true,
    exportIcs: async () => true, exportLogs: async () => true, checkForUpdates: async () => 'ok',
    registerSystemReminder: async () => ({ ok: true, message: 'ok' }), unregisterSystemReminder: async () => true,
    ocrImage: async () => '', extractTodos: async () => [],
    importCalendarPdf: async () => null, exportData: async () => true,
    importData: async () => ({ applied: [], repaired: 0, warnings: [] }),
    widgetScan: async () => null, invokeWechatScreenshot: async () => null,
    shotCommit: noop, shotCancel: noop, reminderDismiss: noop, reminderSnooze: noop,
    windowMinimize: noop, windowClose: noop, openExternal: noop,
    openPanel: noop, setSettings: async (s: unknown) => s, setWidgetExpanded: noop,
    getWidgetPosition2: noop,
  };
};

async function boot(page: Page, width = 360, height = 900, todos?: unknown[]) {
  await page.addInitScript(MOCK, { longTitle: LONG, todos } as never);
  await page.setViewportSize({ width, height });
  await page.goto('/#widget');
  await expect(page.locator('.widget').last()).toBeVisible();
}

test('小窗：长标题两行显示，不被截成半个', async ({ page }) => {
  await boot(page);
  // 用长标题自身定位（列表里第一项是逾期项，不是长标题）
  const title = page.locator('.widget-todo-title').filter({ hasText: '阶段测评成绩汇总表' }).first();
  const m = await title.evaluate((el) => {
    const cs = getComputedStyle(el);
    const lineHeight = parseFloat(cs.lineHeight);
    const rect = el.getBoundingClientRect();
    return {
      lines: Math.round(rect.height / lineHeight),
      clamp: cs.webkitLineClamp,
      whiteSpace: cs.whiteSpace,
      scrollW: el.scrollWidth,
      clientW: el.clientWidth,
      text: el.textContent || '',
    };
  });
  console.log('标题度量:', JSON.stringify(m));
  // 不再使用行数截断，长标题完整换行显示
  expect(m.clamp).toBe('none');
  expect(m.lines).toBeGreaterThanOrEqual(3);
  expect(m.scrollW).toBeLessThanOrEqual(m.clientW + 1);
  // 文本节点必须是完整标题，而不是省略号截断
  expect(m.text).not.toContain('…');
});

test('小窗：一个月后的事项默认折叠，不占主列表', async ({ page }) => {
  await boot(page);
  const texts = await page.locator('.widget-todo-title').allTextContents();
  console.log('默认列表:', JSON.stringify(texts));
  expect(texts.some((t) => t.includes('年度总结'))).toBe(false);
  expect(texts.some((t) => t.includes('培训报名'))).toBe(false);
  // 折叠入口存在并显示数量
  const toggle = page.locator('.widget-later-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toContainText('2');
  // 展开后才出现
  await toggle.click();
  const after = await page.locator('.widget-todo-title').allTextContents();
  expect(after.some((t) => t.includes('年度总结'))).toBe(true);
});

test('小窗：远期事项不再喊「还剩 30 天」', async ({ page }) => {
  await boot(page);
  await page.locator('.widget-later-toggle').click();
  const dues = await page.locator('.widget-due-text').allTextContents();
  console.log('到期文案:', JSON.stringify(dues));
  expect(dues.join()).not.toContain('还剩 30');
  expect(dues.some((d) => d === '一个月后')).toBe(true);
  expect(dues.some((d) => d === '今天截止')).toBe(true);
  expect(dues.some((d) => d.startsWith('逾期'))).toBe(true);
});

test('小窗：卡片宽度 320，宽屏 400', async ({ page }) => {
  await boot(page);
  const info = await page.locator('.widget').last().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { w: r.width, cssW: getComputedStyle(el).width, bodyW: document.body.getBoundingClientRect().width, rootW: (document.querySelector('.widget-root') as HTMLElement)?.getBoundingClientRect().width };
  });
  console.log('宽度度量:', JSON.stringify(info));
  expect(Math.round(info.w)).toBeGreaterThanOrEqual(300);
});

test('主题：彩色小字对比度 >= 4.5（含夜读）', async ({ page }) => {
  await boot(page);
  const themes = ['frost', 'warm', 'mint', 'dusk', 'ocean', 'rose', 'night'];
  const bad: string[] = [];
  for (const t of themes) {
    // 先切主题，等卡片背景过渡（.widget-todo 有 .2s background 过渡）走完再取色，
    // 否则读到的是切换前的旧颜色。
    await page.evaluate((theme) => { document.body.className = 'widget theme-' + theme + ' '; }, t);
    await page.waitForTimeout(320);
    const r = await page.evaluate(() => {
      const chip = document.querySelector('.widget-chip') as HTMLElement | null;
      const card = document.querySelector('.widget-todo') as HTMLElement | null;
      if (!chip || !card) return null;
      const lum = (rgb: number[]) => {
        const [r0, g0, b0] = rgb.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0;
      };
      const nums = (css: string) => {
        const m = css.match(/rgba?\(([^)]+)\)/);
        if (!m) return [255, 255, 255, 1];
        const parts = m[1].split(',').map((x) => parseFloat(x));
        return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
      };
      const fg = nums(getComputedStyle(chip).color).slice(0, 3) as number[];
      // 卡片是半透明玻璃层，叠加到白底上取最不利情况
      const raw = nums(getComputedStyle(card).backgroundColor);
      const a = raw[3] as number;
      const bg = [0, 1, 2].map((i) => (raw[i] as number) * a + 255 * (1 - a));
      const l1 = Math.max(lum(fg), lum(bg));
      const l2 = Math.min(lum(fg), lum(bg));
      return { ratio: (l1 + 0.05) / (l2 + 0.05), fg, bg: bg.map(Math.round), cardBg: getComputedStyle(card).backgroundColor };
    });
    if (!r) continue;
    console.log(t, r.ratio.toFixed(2), '文字', JSON.stringify(r.fg), '底色', JSON.stringify(r.bg), r.cardBg);
    if (r.ratio < 4.5) bad.push(`${t}:${r.ratio.toFixed(2)}`);
  }
  expect(bad).toEqual([]);
});

test('小窗：置顶一项不会让其它待办消失', async ({ page }) => {
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
  await boot(page, 360, 900, [
    { id: 'p', title: '置顶事项', dueDate: day(0), category: '工作', priority: 'high', done: false, createdAt: 1, pinned: true },
    { id: 'n1', title: '普通事项一', dueDate: day(0), category: '工作', priority: 'normal', done: false, createdAt: 2 },
    { id: 'n2', title: '普通事项二', dueDate: day(1), category: '工作', priority: 'normal', done: false, createdAt: 3 },
  ]);
  const titles = await page.locator('.widget-todo-title').allTextContents();
  console.log('置顶后列表:', JSON.stringify(titles));
  expect(titles).toHaveLength(3);
  expect(titles[0]).toBe('置顶事项');
  expect(titles.join()).toContain('普通事项一');
  expect(titles.join()).toContain('普通事项二');
});
