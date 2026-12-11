import { useRef, useState, type RefObject } from 'react';
import { api } from '../api';
import {
  CATEGORIES, daysLeft, formatDueLabel, type Category, type Priority,
  type Recurrence, type Todo,
} from '../../shared/types';
import {
  CheckIcon, EditIcon, GripIcon, PinIcon, RepeatIcon,
  SearchIcon, TrashIcon, UndoIcon,
} from './Icons';
import { parseQuickAdd } from '../../shared/nlp';
import { recurrenceLabel } from '../../shared/recurrence';
import { useI18n } from '../hooks/useI18n';
import { useExitingItems } from '../hooks/useExitingItems';

type Filter = 'today' | 'all' | 'week' | 'overdue' | 'done';

interface Props {
  todos: Todo[];
  onReload(): void;
  focusRef?: RefObject<HTMLInputElement>;
  onDone?(): void;
}

function statusOf(t: Todo) {
  const d = daysLeft(t.dueDate);
  if (t.done) return 'done';
  if (d < 0) return 'overdue';
  if (d <= 3) return 'near';
  return 'normal';
}

export default function TodoView({ todos, onReload, focusRef, onDone }: Props) {
  const t = useI18n();
  const [filter, setFilter] = useState<Filter>('today');
  const [completionTarget, setCompletionTarget] = useState<Todo | null>(null);
  const [visibleCount, setVisibleCount] = useState(50);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Todo | null>(null);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [category, setCategory] = useState<Category>('工作');
  const [priority, setPriority] = useState<Priority>('normal');
  const [note, setNote] = useState('');
  const [subtaskText, setSubtaskText] = useState('');
  const [recurrence, setRecurrence] = useState<Recurrence>('none');
  const [recurrenceInterval, setRecurrenceInterval] = useState(2);
  const [recurrenceWeekday, setRecurrenceWeekday] = useState(1);
  const [recurrenceAnchorDay, setRecurrenceAnchorDay] = useState<number | undefined>(undefined);
  const [recurrenceEnd, setRecurrenceEnd] = useState('');
  const [showUndo, setShowUndo] = useState(false);
  const dragId = useRef<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const { isExiting, exitThen } = useExitingItems();

  const resetForm = () => {
    setTitle(''); setDueDate(''); setCategory('工作'); setPriority('normal');
    setNote(''); setSubtaskText(''); setRecurrence('none'); setRecurrenceInterval(2); setRecurrenceWeekday(1); setRecurrenceEnd(''); setRecurrenceAnchorDay(undefined); setEditing(null);
  };

  const submit = async () => {
    if (!title.trim()) return;
    let finalTitle = title.trim(), finalDate = dueDate, finalCat = category, finalPri = priority, finalNote = note.trim();
    let finalRecurrence = recurrence, finalInterval = recurrenceInterval, finalWeekday = recurrenceWeekday;
    if (!editing) {
      const parsed = parseQuickAdd(finalTitle);
      finalTitle = parsed.title;
      if (parsed.dueDate) finalDate = parsed.dueDate;
      if (parsed.category !== '其他' || /#/.test(title)) finalCat = parsed.category;
      if (parsed.priority !== 'normal' || /!/.test(title)) finalPri = parsed.priority;
      if (parsed.note && !finalNote) { finalNote = parsed.note; setNote(parsed.note); }
      if (parsed.recurrence) {
        finalRecurrence = parsed.recurrence;
        if (parsed.recurrenceInterval) finalInterval = parsed.recurrenceInterval;
        if (parsed.recurrenceWeekday !== undefined) finalWeekday = parsed.recurrenceWeekday;
      }
    }
    const lines = subtaskText.split(/[\n,，、]+/).map(s => s.trim()).filter(Boolean);
    const oldSubs = editing?.subtasks || [];
    const subtasks = lines.map((s, i) => {
      const old = oldSubs.find(o => o.title === s);
      return old ? { ...old } : { id: `${Date.now()}-${i}`, title: s, done: false };
    });
    // 每月重复保留首次设置的锚定日；未设置时从截止日期推断
    const anchorDay = finalRecurrence === 'monthly'
      ? (recurrenceAnchorDay ?? (finalDate ? Number(finalDate.slice(8, 10)) : undefined))
      : undefined;
    const repeatFields = {
      recurrence: finalRecurrence,
      recurrenceInterval: finalRecurrence === 'everyNDays' ? Math.max(1, Math.round(finalInterval)) : undefined,
      recurrenceWeekday: finalRecurrence === 'weekday' ? Math.max(0, Math.min(6, Math.round(finalWeekday))) : undefined,
      recurrenceEnd: finalRecurrence !== 'none' && recurrenceEnd ? recurrenceEnd : undefined,
      recurrenceAnchorDay: anchorDay,
    };
    const todo: Todo = editing
      ? { ...editing, title: finalTitle, dueDate: finalDate, category: finalCat, priority: finalPri, ...repeatFields, note: finalNote || undefined, subtasks: subtasks.length ? subtasks : undefined }
      : { id: `${Date.now()}-${Math.random()}`, title: finalTitle, dueDate: finalDate, category: finalCat, priority: finalPri, ...repeatFields, note: finalNote || undefined, subtasks: subtasks.length ? subtasks : undefined, done: false, createdAt: Date.now(), order: todos.reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1 };
    if (editing) await api().updateTodo(todo); else await api().addTodo(todo);
    resetForm(); onReload(); onDone?.();
  };

  const startEdit = (t: Todo) => {
    setEditing(t); setTitle(t.title); setDueDate(t.dueDate); setCategory(t.category); setPriority(t.priority);
    setNote(t.note || ''); setSubtaskText((t.subtasks || []).map(s => s.title).join('\n'));
    setRecurrence(t.recurrence || 'none'); setRecurrenceInterval(t.recurrenceInterval || 2); setRecurrenceWeekday(t.recurrenceWeekday ?? 1); setRecurrenceEnd(t.recurrenceEnd || ''); setRecurrenceAnchorDay(t.recurrenceAnchorDay);
  };

  const todayKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  const weekEnd = new Date(); weekEnd.setDate(weekEnd.getDate() + 7);
  const weekEndKey = `${weekEnd.getFullYear()}-${String(weekEnd.getMonth() + 1).padStart(2, '0')}-${String(weekEnd.getDate()).padStart(2, '0')}`;
  const counts = {
    today: todos.filter(t => !t.done && t.dueDate && t.dueDate <= weekEndKey).length,
    all: todos.filter(t => !t.done).length,
    week: todos.filter(t => !t.done && t.dueDate && daysLeft(t.dueDate) >= 0 && daysLeft(t.dueDate) <= 7).length,
    overdue: todos.filter(t => !t.done && t.dueDate && daysLeft(t.dueDate) < 0).length,
    done: todos.filter(t => t.done).length,
  };

  const filtered = todos.filter(t => {
    // 「今日聚焦」按周内窗口取数（含逾期），分组时再细分为 逾期/今天/明天/本周稍后
    if (filter === 'today' && (!t.dueDate || t.done || t.dueDate > weekEndKey)) return false;
    if (filter === 'all' && t.done) return false;
    if (filter === 'done' && !t.done) return false;
    if (filter === 'overdue' && (!t.dueDate || t.done || daysLeft(t.dueDate) >= 0)) return false;
    if (filter === 'week' && (!t.dueDate || t.done || daysLeft(t.dueDate) < 0 || daysLeft(t.dueDate) > 7)) return false;
    if (query) {
      const q = query.toLowerCase();
      const hay = [t.title, t.note || '', t.category, ...(t.subtasks || []).map(s => s.title)].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));

  const reorder = async (targetId: string) => {
    const from = dragId.current;
    if (!from || from === targetId) return;
    const ids = filtered.map(t => t.id);
    const i = ids.indexOf(from); const j = ids.indexOf(targetId);
    if (i < 0 || j < 0) return;
    ids.splice(i, 1); ids.splice(j, 0, from);
    await api().reorderTodos(ids);
    dragId.current = null; setDragOver(null); onReload();
  };

  const remove = (id: string) => {
    exitThen(id, async () => { await api().deleteTodo(id); onReload(); });
    setShowUndo(true);
    setTimeout(() => setShowUndo(false), 5000);
  };

  const renderTodoItem = (item: Todo) => {
    const st = statusOf(item);
    const leaving = isExiting(item.id);
    return (
      <div key={item.id} className={`todo-item ${st} ${dragOver === item.id ? 'dragging' : ''} ${leaving ? 'leaving' : ''}`}
        draggable
        onDragStart={() => { dragId.current = item.id; }}
        onDragEnd={() => { dragId.current = null; setDragOver(null); }}
        onDragOver={e => { e.preventDefault(); setDragOver(item.id); }}
        onDragLeave={() => setDragOver(null)}
        onDrop={e => { e.preventDefault(); reorder(item.id); }}>
        <GripIcon size={14} className="grip" />
        <div className={`todo-check ${item.done ? 'done' : ''}`} role="button" aria-label={t('done')}
          onClick={() => {
            if (item.done) { void api().updateTodo({ ...item, done: false }).then(onReload); return; }
            if (item.recurrence && item.recurrence !== 'none') { setCompletionTarget(item); return; }
            // 完成时先播退场动画，再刷新列表；取消完成直接切回
            exitThen(item.id, async () => { await api().updateTodo({ ...item, done: true }); onReload(); });
          }}>{item.done && <CheckIcon size={12} />}</div>
        <div className="todo-main">
          <div className={`todo-title ${item.done ? 'done' : ''}`}>{item.title}</div>
          <div className="todo-meta">
            {item.dueDate && <span className={st === 'overdue' ? 'urgent' : st === 'near' ? 'near' : ''}>{formatDueLabel(item.dueDate)} · {item.dueDate}</span>}
            <span>#{item.category}</span>
            {item.priority === 'high' && <span className="urgent">高优先级</span>}
            {item.pinned && <span>{t('pin')}</span>}
            {item.recurrence && item.recurrence !== 'none' && <span><RepeatIcon size={10} style={{ display: 'inline', verticalAlign: '-1px' }} />{recurrenceLabel(item.recurrence, { interval: item.recurrenceInterval, weekday: item.recurrenceWeekday })}</span>}
          </div>
          {item.note && <div className="todo-note">{item.note}</div>}
          {item.subtasks && item.subtasks.length > 0 && (
            <div className="todo-subtasks-inline">
              {item.subtasks.filter(s => s.done).length}/{item.subtasks.length} {t('subtasks')}
              <div className="todo-subtask-list">
                {item.subtasks.map(s => <label key={s.id}><input type="checkbox" checked={s.done} onChange={async () => {
                  await api().updateTodo({ ...item, subtasks: (item.subtasks || []).map(x => x.id === s.id ? { ...x, done: !x.done } : x) }); onReload();
                }} />{s.title}</label>)}
              </div>
            </div>
          )}
        </div>
        <div className="todo-actions">
          <button className={`icon-btn ${item.pinned ? 'active' : ''}`} aria-label={item.pinned ? t('unpin') : t('pin')} title={item.pinned ? t('unpin') : t('pin')}
            onClick={async () => { await api().updateTodo({ ...item, pinned: !item.pinned }); onReload(); }}>
            <PinIcon size={14} style={item.pinned ? { fill: 'currentColor' } : undefined} />
          </button>
          <button className="icon-btn" aria-label={t('edit')} title={t('edit')} onClick={() => startEdit(item)}><EditIcon size={14} /></button>
          <button className="icon-btn danger" aria-label={t('del')} title={t('del')} onClick={() => remove(item.id)}><TrashIcon size={14} /></button>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="content-header">
        <h2>{t('todos')}</h2>
      </div>

      {showUndo && <div role="status" aria-live="polite" className="notice success"><UndoIcon size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />已删除事项<button className="btn btn-ghost" style={{ padding: '3px 8px', marginLeft: 8 }} onClick={async () => { await api().undoDelete(); onReload(); setShowUndo(false); }}>撤销</button></div>}

      <div className="card">
        <h3>{editing ? t('editing') : t('quickAdd')}</h3>
        <div className="form-row">
          <div className="form-group" style={{ flex: 3 }}>
            <label htmlFor="todo-title">{t('title')}</label>
            <input id="todo-title" ref={focusRef} value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} placeholder="例如：周五交阶段测评成绩 #工作 !高（可直接解析）" />
          </div>
          <div className="form-group">
            <label htmlFor="todo-due">{t('dueDate')}</label>
            <input id="todo-due" type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group"><label htmlFor="todo-category">{t('category')}</label><select id="todo-category" value={category} onChange={e => setCategory(e.target.value as Category)}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></div>
          <div className="form-group"><label htmlFor="todo-priority">{t('priority')}</label><select id="todo-priority" value={priority} onChange={e => setPriority(e.target.value as Priority)}><option value="high">高</option><option value="normal">普通</option><option value="low">低</option></select></div>
          <div className="form-group"><label htmlFor="todo-recurrence">重复</label><select id="todo-recurrence" value={recurrence} onChange={e => setRecurrence(e.target.value as Recurrence)}><option value="none">{t('none')}</option><option value="daily">{t('daily')}</option><option value="workday">{t('workday')}</option><option value="weekly">{t('weekly')}</option><option value="monthly">{t('monthly')}</option><option value="everyNDays">每隔 N 天</option><option value="weekday">每周指定一天</option></select></div>
          {recurrence === 'everyNDays' && <div className="form-group"><label htmlFor="todo-interval">间隔天数</label><input id="todo-interval" type="number" min="1" max="365" value={recurrenceInterval} onChange={e => setRecurrenceInterval(Number(e.target.value))} /></div>}
          {recurrence === 'weekday' && <div className="form-group"><label htmlFor="todo-weekday">提醒日</label><select id="todo-weekday" value={recurrenceWeekday} onChange={e => setRecurrenceWeekday(Number(e.target.value))}>{['周日','周一','周二','周三','周四','周五','周六'].map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>}
          {recurrence !== 'none' && <div className="form-group"><label htmlFor="todo-recur-end">结束日期（可选）</label><input id="todo-recur-end" type="date" min={dueDate || undefined} value={recurrenceEnd} onChange={e => setRecurrenceEnd(e.target.value)} aria-describedby="recur-end-hint" /></div>}
          <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
            <button data-guide="add" className="btn btn-primary" onClick={submit}>{editing ? '保存修改' : '添加'}</button>
            {editing && <button className="btn btn-ghost" onClick={resetForm}>取消</button>}
          </div>
        </div>
        <div className="form-group stacked">
          <label htmlFor="todo-note">备注（卡片中展开显示）</label>
          <textarea id="todo-note" value={note} onChange={e => setNote(e.target.value)} placeholder="补充说明、地点、参与人员…" style={{ minHeight: 52 }} />
        </div>
        <div className="form-group stacked">
          <label htmlFor="todo-subtasks">子任务（每行一个，编辑时会保留已勾选状态）</label>
          <textarea id="todo-subtasks" value={subtaskText} onChange={e => setSubtaskText(e.target.value)} placeholder={'收集材料\n撰写初稿\n提交审核'} style={{ minHeight: 52 }} />
        </div>
      </div>

      <div className="form-group search-wrap">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索标题、备注、分类、子任务…" aria-label="搜索待办" style={{ paddingLeft: 32, paddingRight: query ? 32 : 10 }} />
        <SearchIcon size={14} style={{ position: 'absolute', left: 10, bottom: 9, color: 'var(--muted)' }} />
        {query && <button className="search-clear" aria-label="清除搜索" onClick={() => setQuery('')}>×</button>}
      </div>

      <div className="tabs">
        <button className={`tab ${filter === 'today' ? 'active' : ''}`} onClick={() => setFilter('today')}>{t('today')} {counts.today}</button>
        <button className={`tab ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>{t('all')} {counts.all}</button>
        <button className={`tab ${filter === 'week' ? 'active' : ''}`} onClick={() => setFilter('week')}>{t('week')} {counts.week}</button>
        <button className={`tab ${filter === 'overdue' ? 'active' : ''}`} onClick={() => setFilter('overdue')}>{t('overdue')} {counts.overdue}</button>
        <button className={`tab ${filter === 'done' ? 'active' : ''}`} onClick={() => setFilter('done')}>{t('done')} {counts.done}</button>
      </div>

      <div className="todo-list">
        {filtered.length === 0 && <div className="loading">这里空空如也</div>}
        {filter === 'today' ? (
          <>
            {([
              ['逾期未处理', (i: Todo) => !!i.dueDate && i.dueDate < todayKey],
              [t('todayFocus'), (i: Todo) => i.dueDate === todayKey],
              [t('tomorrow'), (i: Todo) => i.dueDate === tomorrowKey],
              [t('weekLater'), (i: Todo) => !!i.dueDate && i.dueDate > tomorrowKey && i.dueDate <= weekEndKey],
            ] as [string, (i: Todo) => boolean][]).map(([label, match]) => {
              const group = filtered.filter(match).slice(0, visibleCount);
              if (!group.length) return null;
              return <div key={label}><div className="group-title">{label}</div>{group.map(renderTodoItem)}</div>;
            })}
          </>
        ) : filtered.slice(0, visibleCount).map(renderTodoItem)}
        {filtered.length > visibleCount && <button className="btn btn-ghost load-more" onClick={() => setVisibleCount(v => v + 50)}>加载更多（剩余 {filtered.length - visibleCount} 项）</button>}
      </div>

      {completionTarget && (
        <div className="modal-mask" onClick={() => setCompletionTarget(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <h3>完成重复事项</h3>
            <p className="setting-desc">「{completionTarget.title}」是重复事项，请选择本次操作方式：</p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={async () => { await api().completeTodo(completionTarget.id, 'once'); setCompletionTarget(null); onReload(); }}>{t('onceKeep')}</button>
              <button className="btn btn-primary" onClick={async () => { await api().completeTodo(completionTarget.id, 'series'); setCompletionTarget(null); onReload(); }}>{t('seriesNext')}</button>
              <button className="btn btn-ghost" onClick={async () => { await api().completeTodo(completionTarget.id, 'skip'); setCompletionTarget(null); onReload(); }}>{t('skipOnce')}</button>
              <button className="btn btn-ghost" onClick={async () => { await api().completeTodo(completionTarget.id, 'end'); setCompletionTarget(null); onReload(); }}>{t('endRepeat')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
