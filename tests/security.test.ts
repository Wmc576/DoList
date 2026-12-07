import { describe, it, expect, vi, beforeEach } from 'vitest';

const openExternal = vi.fn(async () => undefined);
vi.mock('electron', () => ({
  app: { on: vi.fn(), getPath: () => 'D:\\tmp', getVersion: () => '0.0.0' },
  session: {
    defaultSession: {
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
    },
  },
  shell: { openExternal: (...args: unknown[]) => openExternal(...(args as [])) },
}));
vi.mock('../src/main/logger', () => ({ logEvent: vi.fn(), telemetry: vi.fn(), getLogPath: () => '' }));

const { isSafeExternalUrl, openExternalSafe, secureWebPreferences } = await import('../src/main/security');

describe('外链白名单', () => {
  beforeEach(() => openExternal.mockClear());

  it('放行可信域名', () => {
    expect(isSafeExternalUrl('https://github.com/Wmc576/DoList')).toBe(true);
    expect(isSafeExternalUrl('https://raw.githubusercontent.com/a/b/main/x.json')).toBe(true);
  });
  it('拒绝危险协议', () => {
    for (const bad of [
      'file:///C:/Windows/System32/calc.exe',
      'ms-msdt:/id',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox',
      '\\\\server\\share\\evil.exe',
    ]) {
      expect(isSafeExternalUrl(bad), bad).toBe(false);
    }
  });
  it('拒绝非白名单域名与相似域名', () => {
    expect(isSafeExternalUrl('https://evil.com')).toBe(false);
    expect(isSafeExternalUrl('https://github.com.evil.com/x')).toBe(false);
    expect(isSafeExternalUrl('https://evil.com/github.com')).toBe(false);
  });
  it('拒绝带账号密码的 URL', () => {
    expect(isSafeExternalUrl('https://user:pass@github.com/x')).toBe(false);
  });
  it('拒绝超长/非字符串/空值', () => {
    expect(isSafeExternalUrl('https://github.com/' + 'a'.repeat(3000))).toBe(false);
    expect(isSafeExternalUrl(null)).toBe(false);
    expect(isSafeExternalUrl(123)).toBe(false);
    expect(isSafeExternalUrl('')).toBe(false);
  });
  it('openExternalSafe 拦截时不会调用 shell', () => {
    expect(openExternalSafe('file:///C:/Windows/System32/calc.exe')).toBe(false);
    expect(openExternal).not.toHaveBeenCalled();
    expect(openExternalSafe('https://github.com/Wmc576/DoList')).toBe(true);
    expect(openExternal).toHaveBeenCalledTimes(1);
  });
});

describe('窗口安全基线', () => {
  it('webPreferences 必须开启沙箱与上下文隔离', () => {
    const p = secureWebPreferences('/tmp/preload.js');
    expect(p.sandbox).toBe(true);
    expect(p.contextIsolation).toBe(true);
    expect(p.nodeIntegration).toBe(false);
    expect(p.webviewTag).toBe(false);
    expect(p.allowRunningInsecureContent).toBe(false);
    expect(p.preload).toBe('/tmp/preload.js');
  });
});
