import { useEffect, useState } from 'react';
import { api } from '../api';
import type { CalendarData, Todo } from '../../shared/types';
import { CheckIcon, ChevronLeft, ChevronRight, UploadIcon } from './Icons';
import { useI18n } from '../hooks/useI18n';
import { calendarDayInfo } from '../../shared/calendar-day';

interface WeekInfo {
  week: { week: number; startDate: string; endDate: string; note: string };
  inSemester: boolean;
  message?: string;
}

interface Props { calendar: CalendarData | null; todos: Todo[]; onReload?(): void }

const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** 周一为一周之首 */
const mondayIndex = (d: Date) => (d.getDay() + 6) % 7;

export default function CalendarView({ calendar, todos, onReload }: Props) {
  const t = useI18n();
  const [weekInfo, setWeekInfo] = useState<WeekInfo | null>(null);
  const [offset, setOffset] = useState(0);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [mode, setMode] = useState<'week' | 'month'>('month');
  const [monthOffset, setMonthOffset] = useState(0);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);

  useEffect(() => { api().getWeekInfo().then(setWeekInfo); }, []);

  const importCalendar = async () => {
    if (importing) return;
    setImporting(true);
    setNotice({ kind: 'info', text: t('calendarImporting') });
    try {
      const cal = await api().importCalendarPdf();
      if (!cal) { setNotice({ kind: 'info', text: t('importCanceled') }); return; }
      const saved = await api().setCalendar(cal as CalendarData);
      setNotice({ kind: 'ok', text: `${t('calendarImportDone')}：${saved?.name || cal.name}（${saved?.weeks?.length ?? cal.weeks.length} 周）` });
      setOffset(0);
      setMonthOffset(0);
      setSelectedDate('');
      onReload?.();
    } catch (e) {
      setNotice({ kind: 'err', text: `${t('calendarImportFailed')}：${(e as Error)?.message || '未知错误'}` });
    } finally {
      setImporting(false);
    }
  };

  if (!calendar || !weekInfo) return <div className="loading">加载中...</div>;

  const baseIndex = Math.max(0, calendar.weeks.findIndex(w => w.week === weekInfo.week.week));
  const index = Math.min(calendar.weeks.length - 1, Math.max(0, baseIndex + offset));
  const week = calendar.weeks[index];
  const today = new Date();
  // 周视图严格按校历文件中该周的起止日期铺满 7 天，表头按每格真实星期标注，
  // 既不会漏掉首尾日期，也不会出现「周日排到最后但日期在前」的错位。
  const start = new Date(week.startDate + 'T00:00:00');
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i);
    return d;
  });
  const weekStartKey = dateKey(days[0]);
  const weekEndKey = dateKey(days[6]);
  const inWeek = (key: string) => key >= weekStartKey && key <= weekEndKey;
  const activeDate = selectedDate || (inWeek(dateKey(today)) ? dateKey(today) : weekStartKey);
  // 月视图以“今天”为锚点，而不是当前周可能跨到的上个月
  const monthBase = new Date(today.getFullYear(), today.getMonth(), 1);
  const monthStart = new Date(monthBase.getFullYear(), monthBase.getMonth() + monthOffset, 1);
  const monthKey = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, '0')}`;
  const monthDays = Array.from({ length: 42 }, (_, i) => new Date(
    monthStart.getFullYear(), monthStart.getMonth(), 1 - mondayIndex(monthStart) + i,
  ));
  const monthTodos = todos.filter(t => t.dueDate.startsWith(monthKey));
  const weekTodos = todos.filter(t => t.dueDate >= weekStartKey && t.dueDate <= weekEndKey);
  const dayTodos = todos.filter(t => t.dueDate === activeDate);
  const completed = weekTodos.filter(t => t.done).length;
  const rate = weekTodos.length ? Math.round(completed / weekTodos.length * 100) : 0;
  const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日'];
  const weekLabels = days.map(d => weekdayLabels[mondayIndex(d)]);

  const toggleDone = async (todo: Todo) => {
    await api().updateTodo({ ...todo, done: !todo.done });
    onReload?.();
  };

  const renderDay = (d: Date, opts: { outside?: boolean; compact?: boolean }) => {
    const key = dateKey(d);
    const count = todos.filter(t => !t.done && t.dueDate === key).length;
    const info = calendarDayInfo(d);
    const wd = d.getDay();
    const isWeekend = wd === 0 || wd === 6;
    const classes = ['cal-day', 'soft-hover'];
    if (opts.outside) classes.push('outside');
    if (isWeekend) classes.push('weekend');
    if (info.holiday) classes.push('holiday');
    if (key === dateKey(today)) classes.push('today');
    if (key === activeDate) classes.push('selected');
    return (
      <button className={classes.join(' ')} key={key} onClick={() => setSelectedDate(key)}
        title={`${key}${info.festival || info.term ? ` · ${info.festival || info.term}` : ''}${info.holiday ? ' · 法定假日' : ''}${count ? ` · ${count} 项待办` : ''}`}>
        <span className="cal-day-num">{d.getDate()}</span>
        <span className="cal-day-caption">{info.caption}</span>
        {count > 0 && <span className="cal-dot">{count}</span>}
      </button>
    );
  };

  return (
    <>
      <div className="content-header">
        <h2>{t('calendar')}</h2>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className={`tab soft-hover ${mode === 'week' ? 'active' : ''}`} onClick={() => setMode('week')}>周视图</button>
          <button className={`tab soft-hover ${mode === 'month' ? 'active' : ''}`} onClick={() => setMode('month')}>月视图</button>
          {mode === 'week' ? (
            <>
              <button className="tab soft-hover" style={{ display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => setOffset(o => o - 1)} disabled={index <= 0}><ChevronLeft size={13} />{t('prevWeek')}</button>
              <button className="tab soft-hover" style={{ display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => setOffset(o => o + 1)} disabled={index >= calendar.weeks.length - 1}>{t('nextWeek')}<ChevronRight size={13} /></button>
            </>
          ) : (
            <>
              <button className="tab soft-hover" style={{ display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => setMonthOffset(v => v - 1)}><ChevronLeft size={13} />上月</button>
              <button className="tab soft-hover" style={{ display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => setMonthOffset(v => v + 1)}>下月<ChevronRight size={13} /></button>
            </>
          )}
          <button className="tab soft-hover cal-import" style={{ display: 'flex', alignItems: 'center', gap: 4 }}
            onClick={importCalendar} disabled={importing}>
            <UploadIcon size={13} />{importing ? t('calendarImporting') : t('calendarImport')}
          </button>
        </div>
      </div>

      <div className="cal-shell">
        {notice && <div className={`cal-notice ${notice.kind}`}>{notice.text}</div>}

        <div className="cal-panel">
          {mode === 'week' ? (
            <>
              <div className="cal-head">
                <h3>第 {week.week} 周 · {t('weekRhythm')}</h3>
                <p>{week.startDate} — {week.endDate}{week.week === weekInfo.week.week && weekInfo.inSemester ? ` （${t('currentWeek')}）` : ''}</p>
              </div>
              <div className="rhythm-grid">
                <div><span className="muted">{t('all')}</span><b>{weekTodos.length}</b></div>
                <div><span className="muted">{t('done')}</span><b>{completed}</b></div>
                <div><span className="muted">{t('completionRate')}</span><b>{rate}%</b></div>
              </div>
              <div className="rhythm-bar"><span style={{ width: `${rate}%` }} /></div>
              <div className="cal-grid" style={{ marginTop: 14 }}>
                {weekLabels.map((d, i) => <div className={`cal-weekday ${d === '六' || d === '日' ? 'weekend' : ''}`} key={`${d}-${i}`}>周{d}</div>)}
                {days.map(d => renderDay(d, { compact: true }))}
              </div>
            </>
          ) : (
            <>
              <div className="cal-head">
                <h3>{monthStart.getFullYear()} 年 {monthStart.getMonth() + 1} 月</h3>
                <p>{monthKey} · {monthTodos.length} 项待办 · 已完成 {monthTodos.filter(t => t.done).length} 项</p>
              </div>
              <div className="cal-grid" style={{ marginTop: 14 }}>
                {weekdayLabels.map(d => <div className={`cal-weekday ${d === '六' || d === '日' ? 'weekend' : ''}`} key={d}>周{d}</div>)}
                {monthDays.map(d => renderDay(d, { outside: d.getMonth() !== monthStart.getMonth() }))}
              </div>
            </>
          )}
        </div>

        <div className="cal-note">
          <b>{t('dayTodos')}（{activeDate.slice(5)}）：</b>
          {dayTodos.length === 0 ? <div className="muted">{t('noDayTodos')}</div> : (
            <div className="cal-note-list">
              {dayTodos.map(todo => (
                <div className="day-todo" key={todo.id}>
                  <button className={`todo-check ${todo.done ? 'done' : ''}`} aria-label={t('done')} onClick={() => toggleDone(todo)}>{todo.done && <CheckIcon size={11} />}</button>
                  <span className={todo.done ? 'done-text' : ''}>{todo.title}</span>
                  <span className="muted">#{todo.category}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="cal-note">
          <div className="cal-note-head">
            <b>{t('weekNote')}</b>
            <button className="cal-note-btn" onClick={() => { setNoteDraft(week.note); setEditingGoal(false); setEditingNote(v => !v); }}>{editingNote ? '收起' : '校对'}</button>
          </div>
          <div>{week.note || '本周无特殊备注'}</div>
          {editingNote && (
            <div style={{ marginTop: 8 }}>
              <textarea value={noteDraft} onChange={e => setNoteDraft(e.target.value)} className="cal-textarea" />
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button className="btn btn-primary" onClick={async () => { await api().updateCalendarWeek({ ...week, note: noteDraft }); setEditingNote(false); onReload?.(); }}>保存</button>
                <button className="btn btn-ghost" onClick={() => setEditingNote(false)}>取消</button>
              </div>
            </div>
          )}
        </div>

        <div className="cal-note">
          <div className="cal-note-head">
            <b>{t('weekGoal')}</b>
            <button className="cal-note-btn" onClick={() => { setGoalDraft(week.goal || ''); setEditingNote(false); setEditingGoal(v => !v); }}>{editingGoal ? '收起' : '编辑'}</button>
          </div>
          <div>{week.goal || '尚未设定本周重点'}</div>
          {editingGoal && (
            <div style={{ marginTop: 8 }}>
              <textarea value={goalDraft} onChange={e => setGoalDraft(e.target.value)} className="cal-textarea" />
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button className="btn btn-primary" onClick={async () => { await api().updateCalendarWeek({ ...week, goal: goalDraft }); setEditingGoal(false); onReload?.(); }}>保存</button>
                <button className="btn btn-ghost" onClick={() => setEditingGoal(false)}>取消</button>
              </div>
            </div>
          )}
        </div>

        <div className="cal-note">
          <div className="cal-note-head">
            <b>{t('weekTodos')}</b>
            <span className="muted">共 {weekTodos.length} 项</span>
          </div>
          {weekTodos.length === 0 ? <div className="muted">暂无待办</div> : weekTodos.map(todo => (
            <div className="cal-week-todo" key={todo.id}>
              <span className={`cal-week-dot ${todo.done ? 'done' : ''}`} />
              <span className={todo.done ? 'done-text' : ''}>{todo.title}</span>
              <span className="muted">{todo.dueDate.slice(5)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
