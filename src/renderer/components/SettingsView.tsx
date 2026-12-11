import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { BACKGROUND_STYLES, CAT_COATS, CAT_LAYOUTS, CAT_SHAPES, DEFAULT_EXTRACT_RULES, DEFAULT_SETTINGS, SCREENSHOT_HOTKEYS, type Settings } from '../../shared/types';
import { useI18n } from '../hooks/useI18n';
import ConfirmDialog from './ConfirmDialog';
import {
  BellIcon, CalendarIcon, DownloadIcon, GithubIcon, ImageIcon, MonitorIcon, MoonIcon,
  RepeatIcon, RobotIcon, ScanIcon, SettingsIcon, UploadIcon,
} from './Icons';

interface Props { settings: Settings; onChange(s: Settings): void; onReload(): void; }

type Group = 'ai' | 'appearance' | 'capture' | 'reminder' | 'data';

export default function SettingsView({ settings, onChange, onReload }: Props) {
  const t = useI18n();
  const [s, setLocal] = useState<Settings>(settings);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<Record<Group, boolean>>({ ai: false, appearance: false, capture: false, reminder: false, data: false });
  const imageRef = useRef<HTMLInputElement>(null);
  const settingsRef = useRef<Settings>(settings);
  const saveTimer = useRef<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [importMode, setImportMode] = useState<'ask' | 'merge' | 'replace' | null>(null);
  const [aiTest, setAiTest] = useState<{ state: 'idle' | 'testing' | 'ok' | 'fail'; message: string }>({ state: 'idle', message: '' });

  const update = (patch: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setLocal(next);
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      saveTimer.current = null;
      setSaving(true);
      try {
        const saved = await api().setSettings(settingsRef.current);
        onChange(saved);
      } catch {
        setMsg('设置保存失败，请重试');
      } finally {
        setSaving(false);
      }
    }, 220);
  };
  const toggleGroup = (g: Group) => setOpen(o => ({ ...o, [g]: !o[g] }));
  // 设置可能是旧版本落下的残缺对象，取值一律兜底，避免渲染期抛错
  const aiUrl = (s.aiBaseUrl || '').trim();
  const aiUrlInvalid = !!aiUrl && !/^https?:\/\//i.test(aiUrl);
  const aiReady = aiUrlInvalid === false && !!aiUrl && !!s.aiApiKey && !!s.aiApiKey.trim() && !!s.aiModel && !!s.aiModel.trim();
  const runAiTest = async () => {
    setAiTest({ state: 'testing', message: '正在测试…' });
    try {
      const r = await api().testAI();
      setAiTest({ state: r.ok ? 'ok' : 'fail', message: r.message });
    } catch (e) {
      setAiTest({ state: 'fail', message: e instanceof Error ? e.message : '测试失败' });
    }
  };

  useEffect(() => {
    settingsRef.current = settings;
    setLocal(settings);
  }, [settings]);

  useEffect(() => () => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
  }, []);

  const onImage = (file: File) => {
    const img = new Image(); const reader = new FileReader();
    reader.onload = () => {
      img.onload = () => {
        const max = 1400; const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        update({ backgroundImage: canvas.toDataURL('image/jpeg', 0.78), backgroundStyle: 'custom' });
        setMsg('背景图片已就绪，点"保存设置"生效');
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const doExport = async () => { if (await api().exportData()) setMsg('备份已导出'); };
  const doImport = async () => { setImportMode('ask'); };
  const runImport = async (mode: 'merge' | 'replace') => {
    setImportMode(null);
    try {
      const report = await api().importData(mode);
      const parts = [`数据已恢复：${report.applied.join('、') || '无变更'}`];
      if (report.repaired > 0) parts.push(`已跳过 ${report.repaired} 条异常条目`);
      if (report.warnings.length) parts.push(report.warnings.join('；'));
      setMsg(parts.join(' · '));
      onReload();
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : '导入失败');
    }
  };
  const doImportCalendar = async () => {
    setMsg('正在解析校历文件，请稍候...');
    try {
      const cal = await api().importCalendarPdf();
      if (cal) { await api().setCalendar(cal); setMsg(`校历已更新：${cal.name}（${cal.weeks.length} 周）`); onReload(); }
      else setMsg('已取消导入');
    } catch (e: any) { setMsg(e.message || '校历导入失败'); }
  };

  const section = (g: Group, icon: React.ReactNode, title: string, content: React.ReactNode) => (
    <div className="card settings-group">
      <button className="settings-group-head soft-hover" aria-expanded={open[g]} onClick={() => toggleGroup(g)}>
        <span>{icon}{title}</span><span className={`chevron ${open[g] ? 'open' : ''}`}>▾</span>
      </button>
      {open[g] && <div className="settings-group-body">{content}</div>}
    </div>
  );

  return (
    <>
      <div className="content-header">
        <h2>{t('settings')}</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost" onClick={() => { update(DEFAULT_SETTINGS); setMsg('已恢复默认，正在自动保存'); }}>恢复默认</button>
          <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>{saving ? '正在保存…' : '设置修改后自动保存'}</span>
        </div>
      </div>
      {msg && <div role="status" aria-live="polite" className="notice success">{msg}</div>}

      {section('ai', <RobotIcon size={16} /> , t('ai'), <>
        <div className="setting-row"><div><div className="setting-label">API 地址</div><div className="setting-hint" style={aiUrlInvalid ? { color: '#c0392b' } : undefined}>{aiUrlInvalid ? '地址需以 http:// 或 https:// 开头' : '兼容 OpenAI 格式的服务地址，一般以 /v1 结尾；留空则全部本地识别'}</div></div><input type="text" value={s.aiBaseUrl || ''} onChange={e => { update({ aiBaseUrl: e.target.value }); setAiTest({ state: 'idle', message: '' }); }} placeholder="https://api.openai.com/v1" aria-invalid={aiUrlInvalid} /></div>
        <div className="setting-row"><div><div className="setting-label">API 密钥</div><div className="setting-hint">仅保存在本机并用系统加密；留空则完全本地处理</div></div><input type="password" value={s.aiApiKey || ''} onChange={e => { update({ aiApiKey: e.target.value }); setAiTest({ state: 'idle', message: '' }); }} placeholder="sk-..." autoComplete="off" /></div>
        <div className="setting-row"><div><div className="setting-label">模型名称</div><div className="setting-hint">截图识别需使用支持图片输入的模型（如 gpt-4o-mini、glm-4v）</div></div><input type="text" list="ai-model-presets" value={s.aiModel || ''} onChange={e => { update({ aiModel: e.target.value }); setAiTest({ state: 'idle', message: '' }); }} placeholder="gpt-4o-mini" /><datalist id="ai-model-presets"><option value="gpt-4o-mini" /><option value="gpt-4o" /><option value="glm-4v" /><option value="qwen-vl-plus" /><option value="deepseek-chat" /></datalist></div>
        <div className="setting-row"><div><div className="setting-label">连接测试</div><div className="setting-desc">{aiReady ? '发一条最小请求，验证地址、密钥与模型是否真的能用' : '填好地址、密钥与模型后即可测试'}</div>{aiTest.state !== 'idle' && <div className="setting-hint" role="status" aria-live="polite" style={{ color: aiTest.state === 'ok' ? '#1e7a44' : aiTest.state === 'fail' ? '#c0392b' : undefined }}>{aiTest.message}</div>}</div><button className="btn btn-ghost" disabled={!aiReady || aiTest.state === 'testing'} onClick={runAiTest}>{aiTest.state === 'testing' ? '测试中…' : '测试连接'}</button></div>
        <div role="status" aria-live="polite" className="notice error" style={{ marginBottom: 0 }}>开启 AI 后，截图与文字会发送到你配置的第三方服务。密钥使用系统加密存储，且默认不启用 AI；关闭下方开关后不会再发送任何内容。</div>
        <div className="setting-row"><div><div className="setting-label">我同意发送内容到 AI 服务</div><div className="setting-desc">未勾选时始终使用本地 OCR 与本地提取，不联网</div></div><div className={`toggle ${s.aiConsent ? 'on' : ''}`} role="switch" aria-checked={s.aiConsent} onClick={() => update({ aiConsent: !s.aiConsent })} /></div>
        <div className="setting-row"><div><div className="setting-label">{t('extractRules')}</div><div className="setting-hint">JSON：分类关键词与优先级词；错误内容会自动忽略</div></div></div>
        <textarea value={s.extractRulesJson} onChange={e => update({ extractRulesJson: e.target.value })} style={{ width: '100%', minHeight: 90, fontSize: 12, fontFamily: 'monospace' }} />
        <div className="setting-row"><div><div className="setting-label">自定义词典</div><div className="setting-hint">逗号分隔专有名词，提升切词与标题准确度</div></div></div>
        <textarea value={(() => { try { return (JSON.parse(s.extractRulesJson).dictionary || []).join('，'); } catch { return ''; } })()}
          onChange={e => {
            let base: any = {};
            try { base = JSON.parse(s.extractRulesJson); } catch { base = DEFAULT_EXTRACT_RULES; }
            update({ extractRulesJson: JSON.stringify({ ...base, dictionary: e.target.value.split(/[,，\n]/).map(x => x.trim()).filter(Boolean) }) });
          }}
          placeholder="例如：示例机构，工作处，李联系人" style={{ width: '100%', minHeight: 46, fontSize: 12 }} />
      </>)}

      {section('appearance', <MonitorIcon size={16} />, t('appearance'), <>
        <div className="setting-row"><div><div className="setting-label">背景透明度</div><div className="setting-desc">仅卡片背景变透明，文字始终清晰</div></div><input type="range" className="range" min="0.2" max="1" step="0.05" value={s.opacity} onChange={e => { const v = Number(e.target.value); update({ opacity: v }); api().setWidgetOpacity(v); }} /></div>
        <div className="setting-row"><div><div className="setting-label">内容密度</div><div className="setting-desc">紧凑适合小屏，标准更易读</div></div><select value={s.density} onChange={e => update({ density: e.target.value as Settings['density'] })}><option value="standard">标准</option><option value="compact">紧凑</option></select></div>
        <div className="setting-row"><div><div className="setting-label">{t('widgetMode')}</div><div className="setting-desc">{t('widgetModeDesc')}</div></div><select value={s.widgetMode || 'pet'} onChange={e => update({ widgetMode: e.target.value as Settings['widgetMode'] })}><option value="pet">{t('petMode')}</option><option value="card">{t('cardMode')}</option></select></div>
        {(s.widgetMode || 'pet') === 'pet' && <>
          <div className="setting-row"><div><div className="setting-label">{t('petSize')}</div><div className="setting-desc">{t('petSizeDesc')}</div></div><input type="range" className="range" min="64" max="360" step="2" value={s.petSize || 132} onChange={e => update({ petSize: Number(e.target.value) })} style={{ width: 180 }} /><span className="muted" style={{ fontSize: 12, minWidth: 42 }}>{s.petSize || 132}px</span></div>
          <>
            <div className="setting-row"><div><div className="setting-label">{t('catCoat')}</div><div className="setting-desc">7paws 内置 13 种花色；暹罗猫更接近示例效果</div></div><select value={s.catCoat || 'siamese'} onChange={e => update({ catCoat: e.target.value })}>{CAT_COATS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
            <div className="setting-row"><div><div className="setting-label">键盘类型</div><div className="setting-desc">桌宠面前的键盘配列，鼠标会跟随左右手设置</div></div><select value={s.catLayout || '65'} onChange={e => update({ catLayout: e.target.value as Settings['catLayout'] })}>{CAT_LAYOUTS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}</select></div>
            <div className="setting-row"><div><div className="setting-label">猫咪体型</div><div className="setting-desc">切换头身比例、耳朵和尾巴大小</div></div><select value={s.catShape || 'default'} onChange={e => update({ catShape: e.target.value as Settings['catShape'] })}>{CAT_SHAPES.map(x => <option key={x.value} value={x.value}>{x.label}</option>)}</select></div>
            <div className="setting-row"><div><div className="setting-label">自定义颜色</div><div className="setting-desc">留空使用所选花色的原色；填写后覆盖毛色 / 斑块 / 眼睛</div></div><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="color" aria-label="毛色" title="毛色" value={s.catFurColor || '#e2d6c0'} onChange={e => update({ catFurColor: e.target.value })} style={{ width: 32, height: 26, padding: 0, border: 'none', background: 'none' }} />
              <input type="color" aria-label="斑块色" title="斑块色" value={s.catPatchColor || '#2e2521'} onChange={e => update({ catPatchColor: e.target.value })} style={{ width: 32, height: 26, padding: 0, border: 'none', background: 'none' }} />
              <input type="color" aria-label="眼睛色" title="眼睛色" value={s.catEyeColor || '#8fbde8'} onChange={e => update({ catEyeColor: e.target.value })} style={{ width: 32, height: 26, padding: 0, border: 'none', background: 'none' }} />
              <button className="btn btn-ghost" onClick={() => update({ catFurColor: '', catPatchColor: '', catEyeColor: '' })}>恢复原色</button>
            </div></div>
            <div className="setting-row"><div><div className="setting-label">{t('catSleep')}</div><div className="setting-desc">无操作后进入睡眠状态</div></div><input type="number" min="1" max="120" value={s.catSleepMinutes ?? 10} onChange={e => update({ catSleepMinutes: Math.max(1, Math.min(120, parseInt(e.target.value) || 1)) })} style={{ width: 100 }} /></div>
            <div className="setting-row"><div><div className="setting-label">{t('catIdle')}</div><div className="setting-desc">伸懒腰、打哈欠、舔毛等随机动作</div></div><div className={`toggle ${s.catIdleActions !== false ? 'on' : ''}`} onClick={() => update({ catIdleActions: s.catIdleActions === false })} /></div>
            <div className="setting-row"><div><div className="setting-label">{t('catShowKeyboard')} / {t('catShowMouse')}</div><div className="setting-desc">显示桌宠面前的键盘与小鼠标</div></div><div style={{ display: 'flex', gap: 8 }}><div className={`toggle ${s.catShowKeyboard !== false ? 'on' : ''}`} onClick={() => update({ catShowKeyboard: s.catShowKeyboard === false })} /><div className={`toggle ${s.catShowMouse !== false ? 'on' : ''}`} onClick={() => update({ catShowMouse: s.catShowMouse === false })} /></div></div>
            <div className="setting-row"><div><div className="setting-label">{t('catFollowKeys')}</div><div className="setting-desc">按键时触发小猫敲键盘（默认全局监听，软件未聚焦也生效）</div></div><div className={`toggle ${s.catFollowKeys ? 'on' : ''}`} onClick={() => update({ catFollowKeys: !s.catFollowKeys })} /></div>
            <div className="setting-row"><div><div className="setting-label">全局键盘监听</div><div className="setting-hint">关闭后仅软件窗口聚焦时响应键盘</div></div><div className={`toggle ${s.catGlobalKeys !== false ? 'on' : ''}`} onClick={() => update({ catGlobalKeys: s.catGlobalKeys === false })} /></div>
            <div className="setting-row"><div><div className="setting-label">全局鼠标监听</div><div className="setting-hint">窗口外的鼠标移动也会驱动小猫视线与动作</div></div><div className={`toggle ${s.catGlobalMouse !== false ? 'on' : ''}`} onClick={() => update({ catGlobalMouse: s.catGlobalMouse === false })} /></div>
            <div className="setting-row"><div><div className="setting-label">按键字符提示</div><div className="setting-desc">敲键时在对应键帽上浮出字符；关闭后只敲击不显示</div></div><div className={`toggle ${s.catKeyLabels !== false ? 'on' : ''}`} onClick={() => update({ catKeyLabels: s.catKeyLabels === false })} /></div>
            <div className="setting-row"><div><div className="setting-label">{t('catLeftHanded')}</div><div className="setting-desc">切换左右手敲击方向</div></div><div className={`toggle ${s.catLeftHanded ? 'on' : ''}`} onClick={() => update({ catLeftHanded: !s.catLeftHanded })} /></div>
            <div className="setting-row"><div><div className="setting-label">桌宠内核</div><div className="setting-desc">7paws · MIT · 版权所有 © 2026 7wdn</div></div><button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => api().openExternal('https://github.com/7wdn/7paws')}><GithubIcon size={13} />查看开源项目</button></div>
          </>
        </>}
        <div className="setting-row"><div><div className="setting-label">小窗宽度</div><div className="setting-desc">长标题自适应两行；宽屏再多 80px 用于备注与子任务</div></div><select value={s.widgetSize} onChange={e => update({ widgetSize: e.target.value as Settings['widgetSize'] })}><option value="standard">标准 320px</option><option value="wide">宽屏 400px</option></select></div>
        <div className="setting-row"><div><div className="setting-label">界面语言</div><div className="setting-desc">基础界面语言（词条逐步覆盖）</div></div><select value={s.locale} onChange={e => update({ locale: e.target.value as Settings['locale'] })}><option value="zh-CN">简体中文</option><option value="en-US">English</option></select></div>
        <div className="form-group stacked" style={{ marginTop: 10 }}>
          <label>背景风格</label>
          <div className="theme-grid">
            {BACKGROUND_STYLES.map(item => (
              <button key={item.value} className={`theme-swatch swatch-${item.value} ${s.backgroundStyle === item.value ? 'selected' : ''}`} onClick={() => update({ backgroundStyle: item.value })}>
                <span className="theme-preview" /><span className="theme-name">{item.label}</span><span className="theme-hint">{item.hint}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="setting-row"><div><div className="setting-label">自定义背景图片</div><div className="setting-desc">自动压缩；蒙层颜色跟随主题</div></div><div style={{ display: 'flex', gap: 8 }}>
          <input ref={imageRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => e.target.files?.[0] && onImage(e.target.files[0])} />
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => imageRef.current?.click()}><ImageIcon size={13} />选择图片</button>
          {s.backgroundImage && <button className="btn btn-ghost" onClick={() => update({ backgroundImage: '', backgroundStyle: 'frost' })}>清除</button>}
        </div></div>
        <div className="setting-row"><div><div className="setting-label"><MoonIcon size={12} style={{ display: 'inline', verticalAlign: '-2px' }} /> 夜读模式</div><div className="setting-desc">选择"夜读黑"主题即可深色护眼</div></div><button className="btn btn-ghost" onClick={() => update({ backgroundStyle: s.backgroundStyle === 'night' ? 'frost' : 'night' })}>{s.backgroundStyle === 'night' ? '切回浅色' : '切换夜读黑'}</button></div>
      </>)}

      {section('capture', <ScanIcon size={16} />, t('capture'), <>
        <div className="setting-row"><div><div className="setting-label">截图快捷键</div><div className="setting-desc">任意界面唤起框选截图；与其它软件冲突时换一个组合即可</div></div><select value={s.screenshotHotkey} onChange={e => update({ screenshotHotkey: e.target.value })}>{SCREENSHOT_HOTKEYS.map(h => <option key={h.value} value={h.value}>{h.label}</option>)}</select></div>
        <div className="setting-row"><div><div className="setting-label">实时画面截图</div><div className="setting-desc">开启后在框选完成时重新抓取屏幕，能捕捉到悬浮提示；默认用预抓取画面，避免截图工具自身挡住内容</div></div><div className={`toggle ${s.realtimeCapture ? 'on' : ''}`} role="switch" aria-checked={s.realtimeCapture} onClick={() => update({ realtimeCapture: !s.realtimeCapture })} /></div>
        <div className="setting-row"><div><div className="setting-label">识别方式</div><div className="setting-desc">{(s.aiApiKey || '').trim() && s.aiConsent ? 'AI 视觉模型优先，失败自动回退到本地 OCR；课表和排班表导入时，本地规则读不全也会交给 AI 重新整理' : '本地 OCR：Windows 内置优先，失败切换 Tesseract（首次需联网下载语言包）'}；识别结果在「智能录入」里核对后再保存</div></div><button className="btn btn-ghost" onClick={async () => { setMsg('已唤起截图，框选后到「智能录入」核对'); await api().invokeWechatScreenshot(); }}>立即试一次</button></div>
      </>)}

      {section('reminder', <BellIcon size={16} />, t('reminder'), <>
        <div className="setting-row"><div><div className="setting-label">每日汇总提醒</div><div className="setting-desc">每天定时弹出当日待办</div></div><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><input type="time" value={s.dailyReminderTime} onChange={e => update({ dailyReminderTime: e.target.value })} /><div className={`toggle ${s.dailyReminderEnabled ? 'on' : ''}`} role="switch" aria-checked={s.dailyReminderEnabled} onClick={() => update({ dailyReminderEnabled: !s.dailyReminderEnabled })} /></div></div>
        <div className="setting-row"><div><div className="setting-label">每周汇总提醒</div><div className="setting-desc">每周固定一天弹出本周工作安排</div></div><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <select aria-label="每周提醒的星期" value={s.weeklyReminderWeekday} onChange={e => update({ weeklyReminderWeekday: Number(e.target.value) })}>{['周日','周一','周二','周三','周四','周五','周六'].map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
          <input aria-label="每周提醒时间" type="time" value={s.weeklyReminderTime} onChange={e => update({ weeklyReminderTime: e.target.value })} />
          <div className={`toggle ${s.weeklyReminderEnabled ? 'on' : ''}`} role="switch" aria-checked={s.weeklyReminderEnabled} onClick={() => update({ weeklyReminderEnabled: !s.weeklyReminderEnabled })} />
        </div></div>
        <div className="setting-row"><div><div className="setting-label">临界提醒（按事项）</div><div className="setting-desc">事项在今天/明天截止时单独提醒一次，避免漏做</div></div><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input aria-label="临界提醒时间" type="time" value={s.criticalReminderTime} onChange={e => update({ criticalReminderTime: e.target.value })} />
          <div className={`toggle ${s.criticalReminderEnabled ? 'on' : ''}`} role="switch" aria-checked={s.criticalReminderEnabled} onClick={() => update({ criticalReminderEnabled: !s.criticalReminderEnabled })} />
        </div></div>
        <div className="setting-row"><div><div className="setting-label">系统计划任务提醒</div><div className="setting-desc">通过 Windows 任务计划程序在软件未运行时也能提醒；需以当前用户权限注册，关闭时会自动注销任务</div></div><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className={`toggle ${s.systemReminderEnabled ? 'on' : ''}`} role="switch" aria-checked={s.systemReminderEnabled} onClick={async () => {
            const next = !s.systemReminderEnabled;
            update({ systemReminderEnabled: next });
            if (next) { const r = await api().registerSystemReminder(); setMsg(r.message); if (!r.ok) update({ systemReminderEnabled: false }); }
            else { await api().unregisterSystemReminder(); setMsg('系统计划任务已注销'); }
          }} />
        </div></div>
        <div className="setting-row"><div><div className="setting-label">弹窗提醒</div><div className="setting-desc">以独立弹窗呈现，带"知道了 / 稍后提醒"</div></div><div className={`toggle ${s.popupReminderEnabled ? 'on' : ''}`} role="switch" aria-checked={s.popupReminderEnabled} onClick={() => update({ popupReminderEnabled: !s.popupReminderEnabled })} /></div>
        <div className="setting-row"><div><div className="setting-label"><RepeatIcon size={12} style={{ display: 'inline', verticalAlign: '-2px' }} /> 提醒重复</div><div className="setting-desc">按间隔反复提醒，直到点击"知道了"（这是提醒重复，不是任务重复）</div></div><div className={`toggle ${s.repeatReminderEnabled ? 'on' : ''}`} role="switch" aria-checked={s.repeatReminderEnabled} onClick={() => update({ repeatReminderEnabled: !s.repeatReminderEnabled })} /></div>
        <div className="setting-row"><div><div className="setting-label">重复间隔（分钟）</div><div className="setting-desc">范围 1–120 分钟</div></div><input type="text" inputMode="numeric" value={s.repeatIntervalMinutes} onChange={e => update({ repeatIntervalMinutes: Math.max(1, Math.min(120, parseInt(e.target.value) || 1)) })} style={{ width: 100 }} /></div>
        <div className="setting-row"><div><div className="setting-label">提示音</div><div className="setting-desc">内置三档音量音效</div></div><div className={`toggle ${s.soundEnabled ? 'on' : ''}`} role="switch" aria-checked={s.soundEnabled} onClick={() => update({ soundEnabled: !s.soundEnabled })} /></div>
        <div className="setting-row"><div><div className="setting-label">音量</div><div className="setting-desc">低 / 中 / 高三档</div></div><input type="range" className="range" min="0" max="1" step="0.05" value={s.soundVolume} onChange={e => update({ soundVolume: Number(e.target.value) })} /></div>
      </>)}

      {section('data', <SettingsIcon size={16} />, t('weekPlan') + '与数据', <>
        <div className="setting-row"><div><div className="setting-label"><CalendarIcon size={12} style={{ display: 'inline', verticalAlign: '-2px' }} /> 导入校历</div><div className="setting-desc">导入 PDF；优先 AI 解析，失败自动本地解析，不影响待办</div></div><button className="btn btn-ghost" onClick={doImportCalendar}>选择 PDF 导入</button></div>
        <div className="setting-row"><div><div className="setting-label">开机自启动</div><div className="setting-desc">开机后自动运行本软件</div></div><div className={`toggle ${s.autoLaunch ? 'on' : ''}`} role="switch" aria-checked={s.autoLaunch} onClick={() => update({ autoLaunch: !s.autoLaunch })} /></div>
        <div className="setting-row"><div><div className="setting-label">数据备份</div><div className="setting-desc">导入时可选择"合并"或"覆盖"，避免误覆盖</div></div><div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 5 }} onClick={doExport}><DownloadIcon size={13} />导出备份</button>
          <button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 5 }} onClick={doImport}><UploadIcon size={13} />导入恢复</button>
        </div></div>
        <div className="setting-row"><div><div className="setting-label">日历导出</div><div className="setting-desc">导出 .ics 文件，可导入系统日历</div></div><button className="btn btn-ghost" onClick={async () => setMsg(await api().exportIcs() ? 'ICS 已导出' : '已取消')}>导出 ICS</button></div>
        <div className="setting-row"><div><div className="setting-label">运行日志</div><div className="setting-desc">导出本地日志用于排查问题</div></div><button className="btn btn-ghost" onClick={async () => setMsg(await api().exportLogs() ? '日志已导出' : '已取消')}>导出日志</button></div>
        <div className="setting-row"><div><div className="setting-label">{t('updateUrl')}</div><div className="setting-desc">填写包含 latest.yml 与安装包的静态目录 URL；保存后即可检查更新</div></div><input type="text" value={s.updateUrl} onChange={e => update({ updateUrl: e.target.value })} placeholder="https://example.com/updates/" /></div>
        <div className="setting-row"><div><div className="setting-label">启动自动检查更新</div><div className="setting-desc">打包后启动自动向 GitHub Releases 或自定义更新源检查</div></div><div className={`toggle ${s.autoCheckUpdate ? 'on' : ''}`} role="switch" aria-checked={s.autoCheckUpdate} onClick={() => update({ autoCheckUpdate: !s.autoCheckUpdate })} /></div>
        <div className="setting-row"><div><div className="setting-label">检查更新</div><div className="setting-desc">留空则使用 GitHub Releases；代码签名需通过环境变量 CSC_LINK / CSC_PASSWORD 配置</div></div><button className="btn btn-ghost" onClick={async () => setMsg(await api().checkForUpdates())}>检查更新</button></div>
        <div className="setting-row"><div><div className="setting-label">{t('telemetry')}</div><div className="setting-desc">仅在同意后向下面端点发送事件；留空则只写本地日志</div></div><div className={`toggle ${s.telemetryEnabled ? 'on' : ''}`} role="switch" aria-checked={s.telemetryEnabled} onClick={() => update({ telemetryEnabled: !s.telemetryEnabled })} /></div>
        <div className="setting-row"><div><div className="setting-label">{t('telemetryEndpoint')}</div><div className="setting-desc">可选；接收 POST JSON 的 URL</div></div><input type="text" value={s.telemetryEndpoint} onChange={e => update({ telemetryEndpoint: e.target.value })} placeholder="https://..." /></div>
        <div className="setting-row"><div><div className="setting-label">首次使用引导</div><div className="setting-desc">重新打开聚光灯引导（5 步）</div></div><button className="btn btn-ghost" onClick={async () => { const next = { ...s, onboarded: false }; update(next); await api().setSettings(next); setMsg('引导已重新打开'); }}>重看引导</button></div>
        <div className="setting-row"><div><div className="setting-label">开发者</div><div className="setting-desc">Leo&Skabq · 开源地址 Wmc576/DoList</div></div><button className="btn btn-ghost" style={{ display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => api().openExternal('https://github.com/Wmc576/DoList')}><GithubIcon size={13} />GitHub 仓库</button></div>
      </>)}
      {importMode === 'ask' && (
        <ConfirmDialog
          title="导入备份"
          message="合并会保留现有数据；覆盖会替换全部数据。请选择导入方式。"
          cancelText="取消" confirmText="合并" extraText="覆盖"
          onCancel={() => setImportMode(null)}
          onConfirm={() => runImport('merge')}
          onExtra={() => runImport('replace')}
        />
      )}
    </>
  );
}
