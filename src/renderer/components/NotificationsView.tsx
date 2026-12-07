import { useEffect, useState } from 'react';
import { api } from '../api';
import type { NotificationRecord } from '../../shared/types';
import { BellIcon, CheckIcon, TrashIcon } from './Icons';

export default function NotificationsView() {
  const [list, setList] = useState<NotificationRecord[]>([]);
  const load = async () => setList(await api().getNotifications());
  useEffect(() => { load(); }, []);
  return (
    <>
      <div className="content-header">
        <h2>提醒历史</h2>
        <button className="btn btn-ghost" onClick={async () => { await api().clearNotifications(); load(); }}><TrashIcon size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />清空</button>
      </div>
      <div className="card">
        {list.length === 0 && <div className="loading">暂无提醒记录</div>}
        {list.map(n => (
          <div role="listitem" className="notice" key={n.id} style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <b><BellIcon size={12} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{n.title}</b>
              <span className="muted">{new Date(n.at).toLocaleString('zh-CN')}</span>
            </div>
            <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{n.body}</div>
            {!n.handled && <button className="btn btn-ghost" style={{ marginTop: 6, padding: '3px 8px', fontSize: 12 }} onClick={async () => { setList(await api().markNotificationHandled(n.id)); }}><CheckIcon size={11} style={{ display: 'inline', verticalAlign: '-2px' }} />知道了</button>}
            {n.handled && <span className="muted">已处理</span>}
          </div>
        ))}
      </div>
    </>
  );
}
