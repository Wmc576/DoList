import { api } from '../api';
import type { Settings } from '../../shared/types';
import { CheckIcon, PaletteIcon, PinIcon, ScanIcon } from './Icons';

interface Props { settings: Settings; onClose(): void; }

const STEPS = [
  { icon: <ScanIcon size={22} />, title: '一键智能扫描', text: '点击小窗的"智能扫描"，框选学校通知，自动识别文字并提取事项；也可按快捷键随时截图。' },
  { icon: <PinIcon size={22} />, title: '固定重要卡片', text: '点卡片上的图钉，把最重要的事项固定到桌面小窗；卡片可拖动排序、展开查看详情。' },
  { icon: <PaletteIcon size={22} />, title: '切换主题与背景', text: '点小窗右上角调色板切换 7 套纯色主题（含夜读黑）；设置里还能选自定义图片背景、提醒和开机自启。' },
];

export default function Onboarding({ settings, onClose }: Props) {
  const finish = async () => {
    await api().setSettings({ ...settings, onboarded: true });
    onClose();
  };
  return (
    <div className="onboarding-mask">
      <div className="onboarding-card">
        <h2>欢迎使用校园待办提醒</h2>
        <p className="subtitle">3 步了解最常用的功能</p>
        <div className="onboarding-steps">
          {STEPS.map((s, i) => (
            <div className="onboarding-step" key={i}>
              <div className="onboarding-icon">{s.icon}</div>
              <div><div className="onboarding-title">{i + 1}. {s.title}</div><div className="onboarding-text">{s.text}</div></div>
            </div>
          ))}
        </div>
        <button className="btn btn-primary onboarding-btn" onClick={finish}><CheckIcon size={14} />开始使用</button>
      </div>
    </div>
  );
}
