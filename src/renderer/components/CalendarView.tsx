import { useEffect, useState } from 'react';
import { api } from '../api';
import type { CalendarData, Todo } from '../../shared/types';
import { CheckIcon, ChevronLeft, ChevronRight } from './Icons';
import { useI18n } from '../hooks/useI18n';
import { calendarDayInfo } from '../../shared/calendar-day';

interface WeekInfo {
  week: { week: number; startDate: string; endDate: string; note: string };
  inSemester: boolean;
  message?: string;
}

interface Props { calendar: CalendarData | null; todos: Todo[]; onReload?(): void }

const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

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

  useEffect(() => { api().getWeekInfo().then(setWeekInfo); }, []);

  if (!calendar || !weekInfo) return <div className="loading">加载中...</div>;

  const baseIndex = Math.max(0, calendar.weeks.findIndex(w => w.week === weekInfo.week.week));
  const index = Math.min(calendar.weeks.length - 1, Math.max(0, baseIndex + offset));
  const week = calendar.weeks[index];
  const start = new Date(week.startDate + 'T00:00:00');
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i);
    return d;
  });
  const inWeek = (key: string) => key >= week.startDate && key <= week.endDate;
  const activeDate = selectedDate || (inWeek(dateKey(today)) ? dateKey(today) : week.startDate);
  // 月视图以“今天”为锚点，而不是当前周可能跨到的上个月
  const monthBase = new Date(today.getFullYear(), today.getMonth(), 1);
  const monthStart = new Date(monthBase.getFullYear(), monthBase.getMonth() + monthOffset, 1);
  const monthKey = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, '0')}`;
  const monthDays = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(monthStart.getFullYear(), monthStart.getMonth(), 1 - monthStart.getDay() + i);
    return d;
  });
  const monthTodos = todos.filter(t => t.dueDate.startsWith(monthKey));
  const weekTodos = todos.filter(t => t.dueDate >= week.startDate && t.dueDate <= week.endDate);
  const dayTodos = todos.filter(t => t.dueDate === activeDate);
  const completed = weekTodos.filter(t => t.done).length;
  const rate = weekTodos.length ? Math.round(completed / weekTodos.length * 100) : 0;

  const toggleDone = async (todo: Todo) => {
    await api().updateTodo({ ...todo, done: !todo.done });
    onReload?.();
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
              <button className="tab soft-hover" onClick={() => setMonthOffset(v => v - 1)}><ChevronLeft size={13} />上月</button>
              <button className="tab soft-hover" onClick={() => setMonthOffset(v => v + 1)}>下月<ChevronRight size={13} /></button>
            </>
          )}
        </div>
      </div>

      <div className="card">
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
              {['日','一','二','三','四','五','六'].map(d => <div className="cal-weekday" key={d}>周{d}</div>)}
              {days.map(d => {
                const key = dateKey(d);
                const count = todos.filter(t => !t.done && t.dueDate === key).length;
                return (
                  <button className={`cal-day soft-hover ${key === dateKey(today) ? 'today' : ''} ${key === activeDate ? 'selected' : ''}`} key={key}
                    onClick={() => setSelectedDate(key)} title={`${key}${count ? ` · ${count} 项待办` : ''}`}>
                    {d.getDate()}{count > 0 && <span className="cal-dot">{count}</span>}
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="cal-head">
              <h3>{monthStart.getFullYear()} 年 {monthStart.getMonth() + 1} 月</h3>
              <p>{monthKey} · {monthTodos.length} 项待办 · 已完成 {monthTodos.filter(t => t.done).length} 项</p>
            </div>
            <div className="cal-grid" style={{ marginTop: 14 }}>
              {['日','一','二','三','四','五','六'].map(d => <div className="cal-weekday" key={d}>周{d}</div>)}
              {monthDays.map(d => {
                const key = dateKey(d);
                const outside = d.getMonth() !== monthStart.getMonth();
                const count = todos.filter(t => !t.done && t.dueDate === key).length;
                const info = calendarDayInfo(d);
                return (
                  <button className={`cal-day soft-hover ${outside ? 'outside' : ''} ${key === dateKey(today) ? 'today' : ''} ${key === activeDate ? 'selected' : ''} ${info.holiday ? 'holiday' : ''}`} key={key}
                    onClick={() => setSelectedDate(key)} title={`${key}${info.festival || info.term ? ` · ${info.festival || info.term}` : ''}${info.holiday ? ' · 法定假日' : ''}${count ? ` · ${count} 项待办` : ''}`}>
                    <span className="cal-day-num">{d.getDate()}</span>
                    <span className="cal-day-caption">{info.caption}</span>
                    {count > 0 && <span className="cal-dot">{count}</span>}
                  </button>
                );
              })}
            </div>
          </>
        )}

        <div className="cal-note">
          <b>{t('dayTodos')}（{activeDate.slice(5)}）：</b>
          {dayTodos.length === 0 ? <div className="muted">{t('noDayTodos')}</div> : dayTodos.map(todo => (
            <div className="day-todo" key={todo.id}>
              <button className={`todo-check ${todo.done ? 'done' : ''}`} aria-label={t('done')} onClick={() => toggleDone(todo)}>{todo.done && <CheckIcon size={11} />}</button>
              <span className={todo.done ? 'done-text' : ''}>{todo.title}</span>
              <span className="muted">#{todo.category}</span>
            </div>
          ))}
        </div>

        <div className="cal-note">
          <b>{t('weekNote')}：</b>{week.note || '本周无特殊备注'}
          <button className="btn btn-ghost" style={{ float: 'right', padding: '4px 10px', minHeight: 28, fontSize: 12 }}
            onClick={() => { setNoteDraft(week.note); setEditingGoal(false); setEditingNote(v => !v); }}>{editingNote ? '收起' : '校对'}</button>
          {editingNote && (
            <div style={{ marginTop: 8 }}>
              <textarea value={noteDraft} onChange={e => setNoteDraft(e.target.value)} style={{ width: '100%', minHeight: 56, padding: 8, borderRadius: 7, border: '1px solid #dde3ec' }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button className="btn btn-primary" onClick={async () => { await api().updateCalendarWeek({ ...week, note: noteDraft }); setEditingNote(false); }}>保存</button>
                <button className="btn btn-ghost" onClick={() => setEditingNote(false)}>取消</button>
              </div>
            </div>
          )}
        </div>

        <div className="cal-note">
          <b>{t('weekGoal')}：</b>{week.goal || '尚未设定本周重点'}
          <button className="btn btn-ghost" style={{ float: 'right', padding: '4px 10px', minHeight: 28, fontSize: 12 }}
            onClick={() => { setGoalDraft(week.goal || ''); setEditingNote(false); setEditingGoal(v => !v); }}>{editingGoal ? '收起' : '编辑'}</button>
          {editingGoal && (
            <div style={{ marginTop: 8 }}>
              <textarea value={goalDraft} onChange={e => setGoalDraft(e.target.value)} style={{ width: '100%', minHeight: 48, padding: 8, borderRadius: 7, border: '1px solid #dde3ec' }} />
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button className="btn btn-primary" onClick={async () => { await api().updateCalendarWeek({ ...week, goal: goalDraft }); setEditingGoal(false); }}>保存</button>
                <button className="btn btn-ghost" onClick={() => setEditingGoal(false)}>取消</button>
              </div>
            </div>
          )}
        </div>

        <div className="cal-note">
          <b>{t('weekTodos')}（{weekTodos.length} 项）：</b>
          {weekTodos.length === 0 ? <div>暂无待办</div> : weekTodos.map(todo => (
            <div key={todo.id}>· {todo.title}（{todo.dueDate.slice(5)}{todo.done ? ' · 已完成' : ''}）</div>
          ))}
        </div>
      </div>
    </>
  );
}
