import { useEffect, useState } from 'react';
import { api } from '../api';
import { BellIcon, CheckIcon, ClockIcon } from './Icons';

export default function ReminderPopup() {
  const [data, setData] = useState<{ title: string; body: string }>({ title: '提醒', body: '' });

  useEffect(() => {
    document.body.className = 'reminder';
    api().onReminderData((d) => setData(d));
  }, []);

  return (
    <div className="reminder-card">
      <div className="reminder-head">
        <span><BellIcon size={16} />{data.title}</span>
        <span className="muted"><ClockIcon size={12} />{new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <div className="reminder-body">{data.body.split('\n').map((line, i) => <div key={i}>{line}</div>)}</div>
      <div className="reminder-actions">
        <button className="btn btn-ghost" onClick={() => api().reminderSnooze()}>稍后提醒</button>
        <button className="btn btn-primary" onClick={() => api().reminderDismiss()}><CheckIcon size={14} />知道了</button>
      </div>
    </div>
  );
}
