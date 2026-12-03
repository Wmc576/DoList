import { useMemo, useState } from 'react';
import { api } from '../api';
import type { ScheduleData, ScheduleEntry } from '../../shared/types';
import { ChevronLeft, ChevronRight, PlusIcon, UploadIcon } from './Icons';

interface Props { schedule: ScheduleData | null; onReload(): void; }

const SHIFT_COLORS: Record<string, string> = {
  '早班': 'morning', '早': 'morning', '中班': 'afternoon', '中': 'afternoon',
  '晚班': 'evening', '晚': 'evening', '夜班': 'night', '夜': 'night',
  '休息': 'off', '休': 'off', '调休': 'off', '休假': 'off',
};

function shiftClass(code = '') {
  return Object.entries(SHIFT_COLORS).find(([key]) => code.includes(key))?.[1] || 'other';
}

export default function ShiftView({ schedule, onReload }: Props) {
  const [msg, setMsg] = useState('');
  const [draft, setDraft] = useState<{ date: string; employee: string; shift: string } | null>(null);
  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });

  const data: ScheduleData = schedule || { name: '我的排班表', type: 'shift', periods: [], entries: [] };
  const monthKey = `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}`;
  const days = useMemo(() => Array.from({ length: new Date(cursor.year, cursor.month + 1, 0).getDate() }, (_, i) => i + 1), [cursor]);
  const employees = useMemo(() => [...new Set([...data.periods, ...data.entries.map(e => e.employee).filter((v): v is string => !!v)])], [data]);
  const monthEntries = data.entries.filter(e => (e.date || '').startsWith(monthKey));
  const at = (employee: string, day: number) => monthEntries.find(e => e.employee === employee && +(e.date || '').slice(-2) === day);

  const save = async (next: ScheduleData) => {
    await api().setSchedule({ ...next, type: 'shift' }, 'shift');
    onReload();
  };

  const importFile = async () => {
    const result = await api().importShiftFile();
    if (result) { setMsg('排班表导入成功'); onReload(); }
  };

  const openDraft = (date = `${monthKey}-01`, employee = employees[0] || '') => setDraft({ date, employee, shift: '' });

  const submitDraft = async () => {
    if (!draft?.date || !draft.employee.trim() || !draft.shift.trim()) return;
    const entry: ScheduleEntry = {
      id: `shift-${Date.now()}-${Math.random()}`,
      day: +draft.date.slice(-2),
      period: employees.indexOf(draft.employee) + 1,
      title: `${draft.employee} ${draft.shift}`,
      employee: draft.employee.trim(),
      shift: draft.shift.trim(),
      date: draft.date,
    };
    await save({ ...data, entries: [...data.entries.filter(e => !(e.date === entry.date && e.employee === entry.employee)), entry] });
    setDraft(null); setMsg('班次已保存');
  };

  const removeEntry = async (entry: ScheduleEntry) => {
    if (!window.confirm(`删除 ${entry.date} ${entry.employee} 的班次？`)) return;
    await save({ ...data, entries: data.entries.filter(e => e.id !== entry.id) });
    setMsg('班次已删除');
  };

  return (
    <>
      <div className="content-header">
        <h2>{data.name}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => openDraft()}><PlusIcon size={14} />添加班次</button>
          <button className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={importFile}><UploadIcon size={14} />导入排班表</button>
        </div>
      </div>
      {msg && <div className="notice">{msg}</div>}

      <div className="card">
        <div className="shift-toolbar">
          <button className="tab soft-hover" onClick={() => setCursor(c => c.month === 0 ? { year: c.year - 1, month: 11 } : { ...c, month: c.month - 1 })}><ChevronLeft size={13} />上月</button>
          <strong>{cursor.year} 年 {cursor.month + 1} 月</strong>
          <button className="tab soft-hover" onClick={() => setCursor(c => c.month === 11 ? { year: c.year + 1, month: 0 } : { ...c, month: c.month + 1 })}>下月<ChevronRight size={13} /></button>
          <div className="shift-legend">
            {['早班', '中班', '晚班', '夜班', '休息'].map(s => <span key={s} className={`shift-legend-item ${shiftClass(s)}`}>{s}</span>)}
          </div>
        </div>

        <div className="shift-scroll">
          <table className="shift-table">
            <thead><tr><th>成员</th>{days.map(d => <th key={d} className={d === today.getDate() && cursor.month === today.getMonth() ? 'today' : ''}>{d}</th>)}</tr></thead>
            <tbody>
              {employees.length === 0 && <tr><td colSpan={days.length + 1} className="muted">暂无排班数据，点击“导入排班表”或“添加班次”开始</td></tr>}
              {employees.map(employee => (
                <tr key={employee}>
                  <th>{employee}</th>
                  {days.map(d => {
                    const entry = at(employee, d);
                    return (
                      <td key={d}>
                        {entry ? (
                          <button className={`shift-cell ${shiftClass(entry.shift || '')}`} title={`${entry.date} ${entry.shift}${entry.time ? ` ${entry.time}` : ''}`}
                            onClick={() => removeEntry(entry)}>{entry.shift}</button>
                        ) : (
                          <button className="shift-cell empty soft-hover" onClick={() => openDraft(`${monthKey}-${String(d).padStart(2, '0')}`, employee)}>+</button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {draft && (
        <div className="card">
          <h3>添加班次</h3>
          <div className="form-row">
            <div className="form-group"><label>日期</label><input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></div>
            <div className="form-group"><label>成员</label><input value={draft.employee} onChange={e => setDraft({ ...draft, employee: e.target.value })} /></div>
            <div className="form-group"><label>班次</label><input value={draft.shift} placeholder="早班 / 中班 / 晚班 / 休息" onChange={e => setDraft({ ...draft, shift: e.target.value })} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={submitDraft}>保存</button>
            <button className="btn btn-ghost" onClick={() => setDraft(null)}>取消</button>
          </div>
        </div>
      )}
    </>
  );
}
