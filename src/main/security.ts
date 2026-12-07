import { app, session, shell, type BrowserWindow, type WebContents } from 'electron';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { logEvent } from './logger';

/** 外链白名单：只允许 http/https，且限制在可信域名内，避免 file:// / ms-msdt: 等协议处理器被滥用 */
const ALLOWED_HOSTS = new Set([
  'github.com',
  'www.github.com',
  'raw.githubusercontent.com',
  'api.github.com',
  'objects.githubusercontent.com',
]);

/**
 * 是否允许在当前窗口内导航。
 * 只放行两类：打包后的本地渲染入口（file:// 且必须落在应用目录内），
 * 以及开发模式下 Vite dev server 的 origin。其余一律视为外部导航。
 */
function isInternalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') {
      let target: string;
      try {
        // fileURLToPath 会正确处理 Windows 盘符与百分号编码
        target = path.resolve(fileURLToPath(u)).toLowerCase();
      } catch {
        return false;
      }
      // 渲染入口在 dist/renderer/ 下，而 __dirname 是 dist/main/，因此取上一级
      const roots = [path.dirname(__dirname), process.resourcesPath || '']
        .filter(Boolean)
        .map((r) => path.resolve(r).toLowerCase());
      return roots.some((root) => target === root || target.startsWith(root + path.sep));
    }
    // 与 index.ts 的 rendererUrl() 保持一致：未打包即开发模式，加载 Vite dev server
    if (app.isPackaged) return false;
    const devOrigin = 'http://localhost:5173';
    return u.origin === devOrigin || url.startsWith(devOrigin + '/');
  } catch {
    return false;
  }
}

/** 判断外链是否安全；host 必须命中白名单，且不允许带账号密码 */
export function isSafeExternalUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (u.username || u.password) return false;
  return ALLOWED_HOSTS.has(u.hostname.toLowerCase());
}

/** 安全地打开外链；返回是否放行 */
export function openExternalSafe(raw: unknown): boolean {
  if (!isSafeExternalUrl(raw)) {
    logEvent('WARN', 'blocked openExternal', { url: String(raw).slice(0, 200) });
    return false;
  }
  void shell.openExternal(raw as string).catch((e) => logEvent('ERROR', 'openExternal failed', String(e)));
  return true;
}

const hardenedWebContents = new WeakSet<WebContents>();

/**
 * 统一给窗口做安全加固：
 * - 禁止 window.open / target=_blank 新建窗口
 * - 禁止导航到外部站点（否则 preload 的 contextBridge 会暴露给任意 origin）
 * - 禁止挂在 <webview> 上
 */
export function hardenWindow(win: BrowserWindow): void {
  const wc = win.webContents;
  if (hardenedWebContents.has(wc)) return;
  hardenedWebContents.add(wc);

  wc.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    else logEvent('WARN', 'blocked window.open', { url: String(url).slice(0, 200) });
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, url) => {
    if (isInternalUrl(url)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    else logEvent('WARN', 'blocked navigation', { url: String(url).slice(0, 200) });
  });

  wc.on('will-attach-webview', (event) => {
    event.preventDefault();
    logEvent('WARN', 'blocked webview attach', {});
  });

  // 阻止渲染进程私自跳转到 file:// 之外的内容后继续持有 preload
  wc.on('did-start-navigation', (_e, url, _isInPlace, isMainFrame) => {
    if (!isMainFrame) return;
    if (!isInternalUrl(url)) logEvent('WARN', 'navigation started to unknown url', { url: String(url).slice(0, 200) });
  });
}

/** 全局权限策略：默认拒绝，仅放行本应用确实需要的权限 */
export function installPermissionPolicies(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = permission === 'clipboard-read' || permission === 'media';
    if (!allowed) logEvent('WARN', 'permission denied', { permission });
    callback(allowed);
  });

  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    return permission === 'clipboard-read' || permission === 'media';
  });

  // 阻止外部协议在应用内部被解析
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (event, url) => {
      if (isInternalUrl(url)) return;
      event.preventDefault();
      if (isSafeExternalUrl(url)) void shell.openExternal(url);
    });
  });
}

/** 沙箱化的 webPreferences 公共部分 */
export function secureWebPreferences(preload: string): Electron.WebPreferences {
  return {
    preload,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webviewTag: false,
    allowRunningInsecureContent: false,
    experimentalFeatures: false,
    spellcheck: false,
  };
}
