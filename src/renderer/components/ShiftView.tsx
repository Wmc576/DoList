import { useMemo, useState } from 'react';
import { api } from '../api';
import type { ShiftData, ShiftEntry } from '../../shared/types';
import { ChevronLeft, ChevronRight, DownloadIcon, UploadIcon } from './Icons';
import ConfirmDialog from './ConfirmDialog';

interface Props { schedule: ShiftData | null; onReload(): void; }

const SHIFT_COLORS: Record<string, string> = {
  '早班': 'morning', '早': 'morning', '中班': 'afternoon', '中': 'afternoon',
  '晚班': 'evening', '晚': 'evening', '夜班': 'night', '夜': 'night',
  '休息': 'off', '休': 'off', '调休': 'off', '休假': 'off',
};
const shiftClass = (code = '') => Object.entries(SHIFT_COLORS).find(([key]) => code.includes(key))?.[1] || 'other';
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const uid = () => (globalThis.crypto?.randomUUID?.() ?? `shift-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);


export default function ShiftView({ schedule, onReload }: Props) {
  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [msg, setMsg] = useState('');
  const [confirmMember, setConfirmMember] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; danger?: boolean; confirmText?: string; run(): void | Promise<void> } | null>(null);
  const [memberName, setMemberName] = useState('');
  const [draft, setDraft] = useState<ShiftEntry | null>(null);
  const [bulk, setBulk] = useState({ employee: '', from: iso(today.getFullYear(), today.getMonth(), 1), to: iso(today.getFullYear(), today.getMonth(), 7), shift: '早班', time: '' });

  const data: ShiftData = schedule || { name: '我的排班表', type: 'shift', members: [], entries: [] };
  const monthKey = `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}`;
  const days = useMemo(() => Array.from({ length: new Date(cursor.year, cursor.month + 1, 0).getDate() }, (_, i) => i + 1), [cursor]);
  const members = useMemo(() => [...new Set([...data.members, ...data.entries.map(e => e.employee).filter(Boolean)])], [data]);
  const monthEntries = data.entries.filter(e => e.date.startsWith(monthKey));
  const at = (employee: string, day: number) => monthEntries.find(e => e.employee === employee && +e.date.slice(-2) === day);

  const conflicts = useMemo(() => {
    const groups = new Map<string, number>();
    for (const e of monthEntries) groups.set(`${e.employee}|${e.date}`, (groups.get(`${e.employee}|${e.date}`) || 0) + 1);
    return [...groups.values()].filter(n => n > 1).length;
  }, [monthEntries]);
  const stats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of monthEntries) counts.set(e.shift, (counts.get(e.shift) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [monthEntries]);

  const save = async (next: ShiftData) => { await api().setShiftSchedule({ ...next, type: 'shift' }); onReload(); };

  const importFile = async () => {
    try {
      const result = await api().importShiftFile();
      if (!result) return;
      onReload();
      if (!result.entries.length) {
        setMsg('没识别出班次：表格里要有姓名和日期（或 1~31 的日号）；已配置 AI 时会自动再试一次');
        return;
      }
      setMsg(`排班表导入成功：${result.entries.length} 条 · ${result.members.length} 人`);
    } catch (e: any) {
      setMsg(String(e?.message || '排班表导入失败'));
    }
  };

  const clearAll = () => {
    setConfirm({
      title: '清空当前排班表？',
      message: '将移除全部成员和班次，课表不受影响。此操作不可撤销。',
      danger: true,
      confirmText: '清空排班表',
      run: async () => {
        await save({ ...data, members: [], entries: [] });
        setMsg('排班表已清空');
      },
    });
  };

  const addMember = async () => {
    const name = memberName.trim();
    if (!name) return;
    await save({ ...data, members: [...new Set([...members, name])] });
    setMemberName('');
  };

  const removeMember = async (name: string) => {
    await save({ ...data, members: members.filter(m => m !== name), entries: data.entries.filter(e => e.employee !== name) });
    setConfirmMember(null);
    setMsg(`已移除成员 ${name}`);
  };

  const openDraft = (date: string, employee: string) => {
    const existing = monthEntries.find(e => e.date === date && e.employee === employee);
    setDraft(existing ? { ...existing } : { id: uid(), date, employee, shift: '' });
  };

  const submitDraft = async () => {
    if (!draft?.date || !draft.employee || !draft.shift.trim()) return;
    const next = { ...draft, shift: draft.shift.trim() };
    await save({ ...data, entries: [...data.entries.filter(e => !(e.date === next.date && e.employee === next.employee)), next] });
    setDraft(null); setMsg('班次已保存');
  };

  const bulkFill = async () => {
    if (!bulk.employee || !bulk.from || !bulk.to || !bulk.shift.trim()) return;
    const from = new Date(bulk.from + 'T00:00:00');
    const to = new Date(bulk.to + 'T00:00:00');
    const entries = [...data.entries];
    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const i = entries.findIndex(e => e.date === date && e.employee === bulk.employee);
      const item: ShiftEntry = { id: `shift-${Date.now()}-${i}`, date, employee: bulk.employee, shift: bulk.shift.trim(), time: bulk.time.trim() || undefined };
      if (i >= 0) entries[i] = item; else entries.push(item);
    }
    await save({ ...data, entries });
    setMsg(`已批量填充 ${bulk.employee} 的班次`);
  };

  const copyLastMonth = async () => {
    const prev = new Date(cursor.year, cursor.month - 1, 1);
    const key = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    const copied = data.entries.filter(e => e.date.startsWith(key)).map(e => {
      const day = +e.date.slice(-2);
      const maxDay = new Date(cursor.year, cursor.month + 1, 0).getDate();
      return { ...e, id: `shift-${Date.now()}-${Math.random()}`, date: iso(cursor.year, cursor.month, Math.min(day, maxDay)) };
    });
    if (!copied.length) { setMsg('上月没有可复制的排班'); return; }
    await save({ ...data, entries: [...data.entries.filter(e => !e.date.startsWith(monthKey)), ...copied] });
    setMsg(`已复制上月 ${copied.length} 条班次`);
  };

  const exportCsv = () => {
    const rows = [['日期', '成员', '班次', '时间', '备注'], ...monthEntries.map(e => [e.date, e.employee, e.shift, e.time || '', e.note || ''])];
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${monthKey}-排班表.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="content-header">
        <h2>{data.name}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={exportCsv}><DownloadIcon size={14} />导出 CSV</button>
          <button className="btn btn-ghost" onClick={clearAll} disabled={!data.entries.length && !members.length}>清空</button>
          <button className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={importFile}><UploadIcon size={14} />导入排班表</button>
        </div>
      </div>
      {msg && <div role="status" aria-live="polite" className="notice">{msg}</div>}

      <div className="card">
        <div className="shift-toolbar">
          <button className="tab soft-hover" onClick={() => setCursor(c => c.month === 0 ? { year: c.year - 1, month: 11 } : { ...c, month: c.month - 1 })}><ChevronLeft size={13} />上月</button>
          <strong>{cursor.year} 年 {cursor.month + 1} 月</strong>
          <button className="tab soft-hover" onClick={() => setCursor(c => c.month === 11 ? { year: c.year + 1, month: 0 } : { ...c, month: c.month + 1 })}>下月<ChevronRight size={13} /></button>
          <button className="tab soft-hover" onClick={copyLastMonth}>复制上月</button>
          <div className="shift-legend">{['早班', '中班', '晚班', '夜班', '休息'].map(s => <span key={s} className={`shift-legend-item ${shiftClass(s)}`}>{s}</span>)}</div>
        </div>
        <div className="shift-summary">
          <span>本月 {monthEntries.length} 条</span>
          <span>成员 {members.length} 人</span>
          <span>冲突 {conflicts} 处</span>
          {stats.slice(0, 4).map(([shift, count]) => <span key={shift} className={`shift-legend-item ${shiftClass(shift)}`}>{shift} {count}</span>)}
        </div>

        <div className="shift-members">
          <input value={memberName} placeholder="新增成员姓名" onChange={e => setMemberName(e.target.value)} onKeyDown={e => e.key === 'Enter' && addMember()} />
          <button className="btn btn-ghost" onClick={addMember}>添加成员</button>
          {members.map(m => <span key={m} className="shift-member-chip soft-hover" onClick={() => setConfirmMember(m)} title="点击移除成员">{m}</span>)}
        </div>

        <div className="shift-scroll">
          <table className="shift-table">
            <thead><tr><th>成员</th>{days.map(d => <th key={d} className={d === today.getDate() && cursor.month === today.getMonth() && cursor.year === today.getFullYear() ? 'today' : ''}>{d}</th>)}</tr></thead>
            <tbody>
              {members.length === 0 && <tr><td colSpan={days.length + 1} className="muted">暂无成员，先添加成员或导入排班表</td></tr>}
              {members.map(employee => (
                <tr key={employee}>
                  <th>{employee}</th>
                  {days.map(d => {
                    const entry = at(employee, d);
                    return <td key={d}><button className={`shift-cell ${entry ? shiftClass(entry.shift) : 'empty soft-hover'}`}
                      title={entry ? `${entry.date} ${entry.shift}${entry.time ? ` ${entry.time}` : ''}` : `添加 ${employee} ${d} 日班次`}
                      onClick={() => openDraft(iso(cursor.year, cursor.month, d), employee)}>{entry ? entry.shift : '·'}</button></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>批量填充</h3>
        <div className="form-row">
          <div className="form-group"><label>成员</label><select value={bulk.employee} onChange={e => setBulk({ ...bulk, employee: e.target.value })}><option value="">选择成员</option>{members.map(m => <option key={m}>{m}</option>)}</select></div>
          <div className="form-group"><label>开始</label><input type="date" value={bulk.from} onChange={e => setBulk({ ...bulk, from: e.target.value })} /></div>
          <div className="form-group"><label>结束</label><input type="date" value={bulk.to} onChange={e => setBulk({ ...bulk, to: e.target.value })} /></div>
          <div className="form-group"><label>班次</label><input value={bulk.shift} onChange={e => setBulk({ ...bulk, shift: e.target.value })} /></div>
          <div className="form-group"><label>时间点</label><input value={bulk.time} placeholder="09:00-18:00" onChange={e => setBulk({ ...bulk, time: e.target.value })} /></div>
        </div>
        <button className="btn btn-primary" onClick={bulkFill}>填充</button>
      </div>

      {draft && (
        <div className="card">
          <h3>{monthEntries.some(e => e.id === draft.id) ? '编辑班次' : '添加班次'}</h3>
          <div className="form-row">
            <div className="form-group"><label>日期</label><input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></div>
            <div className="form-group"><label>成员</label><input value={draft.employee} onChange={e => setDraft({ ...draft, employee: e.target.value })} /></div>
            <div className="form-group"><label>班次</label><input value={draft.shift} onChange={e => setDraft({ ...draft, shift: e.target.value })} /></div>
            <div className="form-group"><label>时间</label><input value={draft.time || ''} placeholder="09:00-18:00" onChange={e => setDraft({ ...draft, time: e.target.value })} /></div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={submitDraft}>保存</button>
            <button className="btn btn-ghost" onClick={async () => { await save({ ...data, entries: data.entries.filter(e => e.id !== draft.id) }); setDraft(null); }}>删除</button>
            <button className="btn btn-ghost" onClick={() => setDraft(null)}>取消</button>
          </div>
        </div>
      )}
      {confirmMember && (
        <ConfirmDialog
          title="移除成员？"
          message={`将移除“${confirmMember}”及其全部排班，此操作不可撤销。`}
          danger
          confirmText="移除"
          onCancel={() => setConfirmMember(null)}
          onConfirm={() => removeMember(confirmMember)}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          danger={confirm.danger}
          confirmText={confirm.confirmText}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => { const run = confirm.run; setConfirm(null); await run(); }}
        />
      )}
    </>
  );
}
