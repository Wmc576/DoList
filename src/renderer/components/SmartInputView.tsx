import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CATEGORIES, type Category, type ExtractedTodo, type Priority } from '../../shared/types';
import { parseBatchText, type BatchTodo } from '../../shared/batch-import';
import { FileIcon, MonitorIcon, ScanIcon } from './Icons';
import { useI18n } from '../hooks/useI18n';

interface Props {
  onReload(): void;
  onDone(): void;
  /** 由面板统一接收的截图结果，避免离开本页后截图丢失 */
  incomingShot?: { dataUrl: string; seq: number } | null;
}

/**
 * OCR 调用的统一入口。
 * 真正的超时与取消在主进程（ocr-service）完成：超时会 kill powershell 子进程
 * 或 terminate tesseract worker，这里只负责把异常收敛成空串，避免 UI 卡死。
 */
async function recognize(dataUrl: string): Promise<string> {
  try {
    return await api().ocrImage(dataUrl);
  } catch {
    return '';
  }
}

export default function SmartInputView({ onReload, onDone, incomingShot }: Props) {
  const t = useI18n();
  const [text, setText] = useState('');
  const [image, setImage] = useState<string | undefined>();
  const [imageFrom, setImageFrom] = useState('');
  const [results, setResults] = useState<ExtractedTodo[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const [msg, setMsg] = useState('');
  const [batchText, setBatchText] = useState('');
  const [batchResults, setBatchResults] = useState<BatchTodo[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const batchFileRef = useRef<HTMLInputElement>(null);

  // 截图 → OCR 的统一入口；由面板传入，组件本身不再直接订阅 IPC，
  // 这样在任意页面截图都不会丢失，也不会重复注册监听。
  useEffect(() => {
    if (!incomingShot?.dataUrl) return;
    let cancelled = false;
    const run = async () => {
      const { dataUrl } = incomingShot;
      setImage(dataUrl); setImageFrom('截图');
      setStatus('loading'); setMsg('正在识别文字…');
      const recognized = await recognize(dataUrl);
      if (cancelled) return;
      setStatus('idle');
      if (recognized) { setText(recognized); setMsg('已自动识别文字，可直接编辑后提取事项'); }
      else setMsg('文字识别失败，请手动输入内容');
    };
    run();
    return () => { cancelled = true; };
  }, [incomingShot?.seq, incomingShot?.dataUrl]);

  const onFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const url = reader.result as string;
      setImage(url); setImageFrom(file.name); setStatus('loading'); setMsg('正在识别文字…');
      const recognized = await recognize(url);
      setStatus('idle');
      if (recognized) { setText(recognized); setMsg('已自动识别文字，可直接编辑后提取事项'); }
      else setMsg('已选择图片，可手动输入内容');
    };
    reader.readAsDataURL(file);
  };

  const wechatShot = async () => {
    setMsg('正在唤起截图…');
    try { await api().invokeWechatScreenshot(); } catch (e: any) { setMsg(e.message || '截图失败'); }
  };

  const extract = async () => {
    if (!text.trim() && !image) { setMsg('请先输入文字或截图识别内容'); return; }
    setStatus('loading'); setMsg('');
    try {
      const items = await api().extractTodos(text, image);
      setResults(items); setStatus('done');
      if (items.length === 0) setMsg('没有识别到待办，试试补充更详细的内容');
    } catch (e: any) {
      setMsg(e.message || '识别失败'); setStatus('idle');
    }
  };

  const parseBatch = (value: string) => { setBatchText(value); setBatchResults(parseBatchText(value)); };
  const onBatchFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => parseBatch(String(reader.result || ''));
    reader.readAsText(file, 'utf-8');
  };
  const saveBatch = async () => {
    const payload = batchResults
      .filter((r) => r.title.trim())
      .map((r, i) => ({
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
        title: r.title.trim(),
        dueDate: r.dueDate,
        category: r.category,
        priority: r.priority,
        done: false,
        createdAt: Date.now(),
      }));
    if (payload.length === 0) { setMsg('没有可保存的条目'); return; }
    try {
      // 一次性 IPC 批量写入：避免 N 次全量读写磁盘
      const added = await api().addTodos(payload);
      onReload(); setBatchText(''); setBatchResults([]);
      setMsg(`已批量保存 ${added} 项`);
      setTimeout(onDone, 800);
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : '批量保存失败');
    }
  };

  const updateResult = (i: number, patch: Partial<ExtractedTodo>) => {
    setResults(rs => rs.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  };

  const save = async () => {
    const payload = results
      .filter((r) => r.title.trim())
      .map((r, i) => ({
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 8)}`,
        title: r.title.trim(),
        dueDate: r.dueDate,
        category: r.category,
        priority: r.priority,
        note: r.note,
        done: false,
        createdAt: Date.now(),
      }));
    if (payload.length === 0) { setMsg('没有可保存的条目'); return; }
    try {
      const added = await api().addTodos(payload);
      onReload(); setText(''); setImage(undefined); setResults([]); setStatus('idle');
      setMsg(added > 1 ? `已保存 ${added} 条待办` : '已保存到待办列表');
      setTimeout(onDone, 800);
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : '保存失败');
    }
  };

  return (
    <>
      <div className="content-header"><h2>智能录入</h2></div>

      <div className="card">
        <h3>输入内容</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <button className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={wechatShot}><MonitorIcon size={14} />截图</button>
          <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
            onChange={e => e.target.files?.[0] && onFile(e.target.files[0])} />
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={() => fileRef.current?.click()}><FileIcon size={14} />选择图片</button>
          {image && <span className="muted" style={{ alignSelf: 'center' }}>已选择：{imageFrom}</span>}
        </div>
        <div className="form-group">
          <label>或直接输入通知文字（支持 Ctrl+V）</label>
          <textarea value={text} onChange={e => setText(e.target.value)} placeholder={'例如：请各位联系人于 11月27日前 提交本月方案，下周一前完成阶段测评成绩录入……'} />
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={extract} disabled={status === 'loading'}><ScanIcon size={14} />{status === 'loading' ? '识别中...' : '开始识别'}</button>
        </div>
      </div>

      <div className="card">
        <h3>{t('batchImport')}（Excel / 钉钉）</h3>
        <div className="setting-desc" style={{ marginBottom: 8 }}>{t('batchHint')}</div>
        <textarea value={batchText} onChange={e => parseBatch(e.target.value)} placeholder={'事项标题\t截止日期\t分类\t优先级\n提交本月方案\t11月27日\t工作\t高'} style={{ minHeight: 80 }} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input ref={batchFileRef} type="file" accept=".csv,.txt" style={{ display: 'none' }} onChange={e => e.target.files?.[0] && onBatchFile(e.target.files[0])} />
          <button className="btn btn-ghost" onClick={() => batchFileRef.current?.click()}>选择 CSV/TXT</button>
          <button className="btn btn-primary" disabled={batchResults.length === 0} onClick={saveBatch}>{t('batchSave')}（{batchResults.length}）</button>
        </div>
        {batchResults.length > 0 && <div className="setting-desc" style={{ marginTop: 8 }}>{batchResults.slice(0, 5).map((r, i) => <div key={i}>· {r.title} · {r.dueDate || '无日期'} · {r.category}</div>)}</div>}
      </div>

      {status === 'loading' && <div className="card"><div className="skeleton" style={{ width: '70%', marginBottom: 10 }} /><div className="skeleton" style={{ width: '45%' }} /></div>}
      {msg && <div className={`notice ${msg.includes('已保存') || msg.includes('已就绪') || msg.includes('已读取') ? 'success' : msg.includes('失败') || msg.includes('尚未') ? 'error' : ''}`}>{msg}</div>}

      {status === 'done' && results.length > 0 && (
        <div className="card">
          <h3>识别结果</h3>
          {results.map((r, i) => (
            <div key={i} style={{ borderBottom: '1px solid var(--border)', padding: '10px 0' }}>
              <div className="form-row">
                <div className="form-group" style={{ flex: 3 }}>
                  <label>事项标题{r.lowConfidence && <span className="confidence-badge">{t('lowConfidence')}{r.confidence ? ` ${Math.round(r.confidence * 100)}%` : ''}</span>}</label>
                  <input value={r.title} onChange={e => updateResult(i, { title: e.target.value })} />
                </div>
                <div className="form-group">
                  <label>截止日期</label>
                  <input type="date" value={r.dueDate} onChange={e => updateResult(i, { dueDate: e.target.value })} />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>分类</label>
                  <select value={r.category} onChange={e => updateResult(i, { category: e.target.value as Category })}>
                    {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label>优先级</label>
                  <select value={r.priority} onChange={e => updateResult(i, { priority: e.target.value as Priority })}>
                    <option value="high">高</option><option value="normal">普通</option><option value="low">低</option>
                  </select>
                </div>
              </div>
            </div>
          ))}
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-primary" onClick={save}>确认保存全部</button>
          </div>
        </div>
      )}
    </>
  );
}
