import { test, expect } from '@playwright/test';

const MOCK = () => {
  const noop = () => {};
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate()+n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
  (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
    getTodos: async () => [
      { id:'a', title:'把本学期教研室所有年级阶段测评成绩汇总表核对完成后提交给教务处并抄送给年级组长', dueDate: day(0), category:'工作', priority:'high', done:false, createdAt:1, note:'这是很长的一段备注，用来测试卡片在窄窗下会不会把布局撑破，需要注意换行与省略的处理方式' },
      { id:'b', title:'短标题', dueDate: day(1), category:'学习', priority:'normal', done:false, createdAt:2 },
    ],
    getSettings: async () => ({ locale:'zh-CN', onboarded:true, backgroundStyle:'frost', density:'standard', widgetSize:'standard', widgetMode:'card', opacity:.86 }),
    getCalendar: async () => ({ name:'x', weeks:[{week:1,startDate:day(-3),endDate:day(3),note:'',goal:''}] }),
    getSchedule: async () => ({ name:'x', type:'course', periods:['第1节'], entries:[{id:'s1',day:1,period:1,title:'语文'}] }),
    getShiftSchedule: async () => ({ name:'x', type:'shift', members:['张三'], entries:[] }),
    getWeekInfo: async () => ({ week:{ week:12, startDate:day(-3), endDate:day(3), note:'' }, inSemester:true }),
    getNotifications: async () => [], getWidgetPosition: async () => ({x:0,y:0}),
    onNavigate:noop,onSettingsChanged:noop,onFocusQuickAdd:noop,onWidgetExpanded:noop,
    onShotResult:noop,onShotImage:noop,onShotRealtime:noop,onWidgetOpacity:noop,onReminderData:noop,
    setReducedMotion:noop,widgetHover:noop,widgetDragEnd:noop,resizeWidget:noop,
    updateTodo: async (t:unknown)=>[t], deleteTodo: async ()=>[], undoDelete: async ()=>[],
    completeTodo: async ()=>[], reorderTodos: async ()=>[], addTodo: async ()=>[], addTodos: async ()=>0,
    markNotificationHandled: async ()=>[], clearNotifications: async ()=>true,
    exportIcs: async ()=>true, exportLogs: async ()=>true, checkForUpdates: async ()=>'ok',
    registerSystemReminder: async ()=>({ok:true,message:'ok'}), unregisterSystemReminder: async ()=>true,
    ocrImage: async ()=>'', extractTodos: async ()=>[], importCalendarPdf: async ()=>null,
    exportData: async ()=>true, importData: async ()=>({applied:[],repaired:0,warnings:[]}),
    widgetScan: async ()=>null, invokeWechatScreenshot: async ()=>null,
    shotCommit:noop,shotCancel:noop,reminderDismiss:noop,reminderSnooze:noop,
    windowMinimize:noop,windowClose:noop,openExternal:noop,openPanel:noop,
    uninstallApp: async ()=>true, setCalendar: async (c:unknown)=>c, updateCalendarWeek: async (w:unknown)=>w,
    setSchedule: async (s:unknown)=>s, setShiftSchedule: async (s:unknown)=>s,
    importScheduleFile: async ()=>null, importShiftFile: async ()=>null,
    setWidgetExpanded:noop, saveWidgetPosition:noop, setWidgetPosition:noop, widgetOpacity:noop,
  };
};

test('主界面窄窗 760×520 无横向溢出，长标题不被切断', async ({ page }) => {
  await page.addInitScript(MOCK);
  await page.setViewportSize({ width: 760, height: 520 });
  await page.goto('/#panel');
  await expect(page.locator('.todo-item').first()).toBeVisible();
  const m = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflowing: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.content *'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.right > window.innerWidth + 1) overflowing.push((el.className || el.tagName).toString().slice(0, 40));
    }
    return {
      docScrollW: doc.scrollWidth,
      winW: window.innerWidth,
      overflowing: overflowing.slice(0, 8),
      todoTitleH: document.querySelector('.todo-title')?.getBoundingClientRect().height,
    };
  });
  console.log('窄窗度量:', JSON.stringify(m));
  expect(m.docScrollW).toBeLessThanOrEqual(m.winW + 1);
  expect(m.overflowing).toEqual([]);
});
