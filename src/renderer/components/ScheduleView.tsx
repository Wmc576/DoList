import { useEffect, useState } from 'react';
import { api } from '../api';
import { DEFAULT_SCHEDULE } from '../../shared/schedule';
import type { ScheduleData, ScheduleEntry } from '../../shared/types';
import { CalendarIcon, EditIcon, PlusIcon, TrashIcon, UploadIcon } from './Icons';
import { useI18n } from '../hooks/useI18n';
import ConfirmDialog from './ConfirmDialog';

interface Props { schedule: ScheduleData | null; onReload(): void; inSemester?: boolean; }

interface Draft {
  day: number;
  period: number;
  entry?: ScheduleEntry;
  title: string;
  time: string;
  location: string;
  teacher: string;
  weeks: string;
  note: string;
}

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export default function ScheduleView({ schedule, onReload, inSemester = true }: Props) {
  const t = useI18n();
  const [msg, setMsg] = useState('');
  const [confirm, setConfirm] = useState<{ title: string; message: string; danger?: boolean; confirmText?: string; run: () => Promise<void> } | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const data: ScheduleData = { ...(schedule || DEFAULT_SCHEDULE), type: 'course' };
  const periods = data.periods?.length ? data.periods : DEFAULT_SCHEDULE.periods;
  // 只有在学期周内才高亮当天，避免非当前周仍固定显示周五高亮
  const today = inSemester ? (now.getDay() + 6) % 7 + 1 : 0;

  const entriesAt = (day: number, period: number) =>
    data.entries.filter(e => e.day === day && e.period === period);

  const openDraft = (day: number, period: number, entry?: ScheduleEntry) => {
    setDraft({
      day, period, entry,
      title: entry?.title || '', time: entry?.time || '', location: entry?.location || '',
      teacher: entry?.teacher || '', weeks: entry?.weeks || '', note: entry?.note || '',
    });
  };

  const importFile = async () => {
    setMsg(t('scheduleImporting'));
    try {
      const result = await api().importScheduleFile();
      if (!result) { setMsg(''); return; }
      onReload();
      if (!result.entries.length) {
        setMsg('没识别出课程：请确认表格含「周一~周日」表头和节次列；已配置 AI 时会自动再试一次');
        return;
      }
      setMsg(`已导入 ${result.entries.length} 条${result.type === 'course' ? '课程' : '班次'}`);
    } catch (e: any) {
      setMsg(e?.message || t('scheduleImportFailed'));
    }
  };

  const saveDraft = async () => {
    if (!draft || !draft.title.trim()) return;
    const entry: ScheduleEntry = {
      id: draft.entry?.id || `sch-${Date.now()}-${Math.random()}`,
      day: draft.day, period: draft.period, title: draft.title.trim(),
      time: draft.time.trim() || undefined,
      location: draft.location.trim() || undefined,
      teacher: draft.teacher.trim() || undefined,
      weeks: draft.weeks.trim() || undefined,
      note: draft.note.trim() || undefined,
    };
    const next: ScheduleData = {
      ...data,
      entries: [...data.entries.filter(e => e.id !== entry.id), entry],
      importedAt: Date.now(),
    };
    await api().setSchedule(next);
    setDraft(null); setMsg(t('settingsSaved')); onReload();
  };

  const removeEntry = (entry: ScheduleEntry) => {
    setConfirm({
      title: '删除这条课程？',
      message: `“${entry.title}”将从当前课表中移除，此操作不可撤销。`,
      danger: true,
      run: async () => {
        await api().setSchedule({ ...data, entries: data.entries.filter(e => e.id !== entry.id) });
        setMsg('已删除'); onReload();
      },
    });
  };

  const clearAll = () => {
    setConfirm({
      title: '清空当前课表？',
      message: '将移除当前课表中的全部课程，排班表不受影响。此操作不可撤销。',
      danger: true,
      confirmText: '清空课表',
      run: async () => {
        await api().setSchedule({ ...data, entries: [] });
        setMsg('已清空'); onReload();
      },
    });
  };

  return (
    <>
      <div className="content-header">
        <h2>{data.name || t('courseSchedule')}</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => openDraft(today || 1, 1)}><PlusIcon size={14} />{t('add')}</button>
          <button className="btn btn-ghost" onClick={clearAll} disabled={!data.entries.length}>{t('clear')}</button>
          <button className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={importFile}><UploadIcon size={14} />{t('scheduleImport')}</button>
        </div>
      </div>

      {msg && <div role="status" aria-live="polite" className="notice">{msg}</div>}

      <div className="card schedule-card">
        <div className="schedule-title">
          <div><CalendarIcon size={16} /> {data.name}</div>
          <span className="muted">{data.type === 'course' ? t('courseSchedule') : t('shiftSchedule')} · {data.entries.length} 条 · {t('scheduleImportHint')}</span>
        </div>
        <div className="schedule-grid">
          <div className="schedule-head schedule-period">{t('period')}</div>
          {WEEKDAYS.map((d, i) => <div key={d} className={`schedule-head ${i + 1 === today ? 'today' : ''}`}>{d}</div>)}
          {periods.map((label, row) => [
            <div key={`p-${row}`} className="schedule-period">{label}</div>,
            ...WEEKDAYS.map((_, col) => {
              const day = col + 1;
              const entries = entriesAt(day, row + 1);
              return (
                <div key={`c-${row}-${day}`} className={`schedule-cell ${day === today ? 'today' : ''}`}>
                  {entries.map(entry => (
                    <div key={entry.id} className="schedule-entry" onClick={() => openDraft(day, row + 1, entry)}>
                      <div className="schedule-entry-title">{entry.title}</div>
                      {(entry.time || entry.weeks) && <div className="schedule-entry-meta">{[entry.time, entry.weeks].filter(Boolean).join(' · ')}</div>}
                      {(entry.location || entry.teacher) && <div className="schedule-entry-meta">{[entry.location, entry.teacher].filter(Boolean).join(' · ')}</div>}
                      <div className="schedule-entry-actions">
                        <button aria-label={t('edit')} onClick={e => { e.stopPropagation(); openDraft(day, row + 1, entry); }}><EditIcon size={11} /></button>
                        <button aria-label={t('del')} onClick={e => { e.stopPropagation(); removeEntry(entry); }}><TrashIcon size={11} /></button>
                      </div>
                    </div>
                  ))}
                  {!entries.length && <button className="schedule-add" onClick={() => openDraft(day, row + 1)} title={t('add')}><PlusIcon size={12} /></button>}
                </div>
              );
            }),
          ])}
        </div>
      </div>

      {draft && (
        <div className="modal-mask" onClick={() => setDraft(null)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <h3>{draft.entry ? t('edit') : t('add')} · {WEEKDAYS[(draft.day || 1) - 1]} 第 {draft.period} 节</h3>
            <div className="form-group"><label>{t('title')}</label><input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} autoFocus /></div>
            <div className="form-row">
              <div className="form-group"><label>时间</label><input value={draft.time} onChange={e => setDraft({ ...draft, time: e.target.value })} placeholder="09:00-10:30" /></div>
              <div className="form-group"><label>周次</label><input value={draft.weeks} onChange={e => setDraft({ ...draft, weeks: e.target.value })} placeholder="1-16周 / 单周" /></div>
            </div>
            <div className="form-row">
              <div className="form-group"><label>地点</label><input value={draft.location} onChange={e => setDraft({ ...draft, location: e.target.value })} placeholder="三楼301" /></div>
              <div className="form-group"><label>负责人 / 人员</label><input value={draft.teacher} onChange={e => setDraft({ ...draft, teacher: e.target.value })} /></div>
            </div>
            <div className="form-group"><label>{t('note')}</label><textarea value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} style={{ minHeight: 60 }} /></div>
            <div className="modal-actions">
              <button className="btn btn-primary" onClick={saveDraft}>{draft.entry ? t('save') : t('add')}</button>
              <button className="btn btn-ghost" onClick={() => setDraft(null)}>{t('cancel')}</button>
            </div>
          </div>
        </div>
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
