import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CATEGORIES, type Category, type ExtractedTodo, type Priority } from '../../shared/types';
import { parseBatchText, type BatchTodo } from '../../shared/batch-import';
import { ClipboardIcon, FileIcon, MonitorIcon, ScanIcon } from './Icons';
import { useI18n } from '../hooks/useI18n';

interface Props { onReload(): void; onDone(): void; }

async function recognizeWithTimeout(dataUrl: string, ms = 65000): Promise<string> {
  return Promise.race([
    api().ocrImage(dataUrl),
    new Promise<string>((resolve) => window.setTimeout(() => resolve(''), ms)),
  ]);
}

export default function SmartInputView({ onReload, onDone }: Props) {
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

  useEffect(() => {
    api().onShotResult(async (dataUrl) => {
      if (!dataUrl) { setMsg('截图已取消'); return; }
      setImage(dataUrl); setImageFrom('截图');
      setStatus('loading'); setMsg('正在本地识别文字…');
      const recognized = await recognizeWithTimeout(dataUrl);
      setStatus('idle');
      if (recognized) { setText(recognized); setMsg('已自动识别文字，可直接编辑后提取事项'); }
      else setMsg('文字识别失败，请手动输入内容');
    });
  }, []);

  const onFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const url = reader.result as string;
      setImage(url); setImageFrom(file.name); setStatus('loading'); setMsg('正在本地识别文字…');
      const recognized = await recognizeWithTimeout(url);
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

  const pasteImage = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        if (item.types.some(t => t.startsWith('image/'))) {
          const blob = await item.getType(item.types.find(t => t.startsWith('image/'))!);
          const reader = new FileReader();
          reader.onload = async () => {
            const url = reader.result as string;
            setImage(url); setImageFrom('剪贴板'); setStatus('loading'); setMsg('正在本地识别文字…');
            const recognized = await recognizeWithTimeout(url);
            setStatus('idle');
            if (recognized) { setText(recognized); setMsg('已自动识别文字，可直接编辑后提取事项'); }
            else setMsg('已读取剪贴板图片，可手动输入内容');
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
      setMsg('剪贴板中没有图片');
    } catch { setMsg('无法读取剪贴板，请使用截图按钮'); }
  };

  const extract = async () => {
    if (!text.trim() && !image) { setMsg('请先截图或粘贴文字'); return; }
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
    for (const r of batchResults) {
      if (!r.title.trim()) continue;
      await api().addTodo({
        id: `${Date.now()}-${Math.random()}`, title: r.title.trim(), dueDate: r.dueDate,
        category: r.category, priority: r.priority, done: false, createdAt: Date.now(),
      });
    }
    onReload(); setBatchText(''); setBatchResults([]); setMsg(`已批量保存 ${batchResults.length} 项`);
    setTimeout(onDone, 800);
  };

  const updateResult = (i: number, patch: Partial<ExtractedTodo>) => {
    setResults(rs => rs.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  };

  const save = async () => {
    for (const r of results) {
      if (!r.title.trim()) continue;
      await api().addTodo({
        id: `${Date.now()}-${Math.random()}`, title: r.title.trim(),
        dueDate: r.dueDate, category: r.category, priority: r.priority, note: r.note,
        done: false, createdAt: Date.now(),
      });
    }
    onReload(); setText(''); setImage(undefined); setResults([]); setStatus('idle');
    setMsg('已保存到待办列表');
    setTimeout(onDone, 800);
  };

  return (
    <>
      <div className="content-header"><h2>智能录入</h2></div>

      <div className="card">
        <h3>① 放入通知内容</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <button className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={wechatShot}><MonitorIcon size={14} />截图</button>
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={pasteImage}><ClipboardIcon size={14} />读取剪贴板</button>
          <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
            onChange={e => e.target.files?.[0] && onFile(e.target.files[0])} />
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={() => fileRef.current?.click()}><FileIcon size={14} />选择图片</button>
          {image && <span className="muted" style={{ alignSelf: 'center' }}>已选择：{imageFrom}</span>}
        </div>
        <div className="form-group">
          <label>或直接粘贴通知文字（支持 Ctrl+V）</label>
          <textarea value={text} onChange={e => setText(e.target.value)} placeholder={'例如：请各位老师于 11月27日前 提交本月教案，下周一前完成月考成绩录入……'} />
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="btn btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={extract} disabled={status === 'loading'}><ScanIcon size={14} />{status === 'loading' ? '识别中...' : '开始识别'}</button>
        </div>
      </div>

      <div className="card">
        <h3>{t('batchImport')}（Excel / 钉钉）</h3>
        <div className="setting-desc" style={{ marginBottom: 8 }}>{t('batchHint')}</div>
        <textarea value={batchText} onChange={e => parseBatch(e.target.value)} placeholder={'事项标题\t截止日期\t分类\t优先级\n提交本月教案\t11月27日\t教务\t高'} style={{ minHeight: 80 }} />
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
          <h3>② 确认识别结果（可修改）</h3>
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
