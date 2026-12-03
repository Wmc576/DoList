import { describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { IPC } from '../src/shared/ipc';

const source = fs.readFileSync(path.resolve(__dirname, '../src/main/preload.ts'), 'utf8');

describe('preload 打包安全', () => {
  it('沙箱 preload 不得在运行时引用本地模块', () => {
    const runtimeImports = source.split('\n').filter(line =>
      /^\s*import\s+(?!type\b)/.test(line) && !/from ['"]electron['"]/.test(line));
    expect(runtimeImports).toEqual([]);
    expect(source).not.toMatch(/require\(['"]\.\.?\//);
  });

  it('preload 内联的通道名与共享定义保持一致', () => {
    expect(IPC.globalKey).toBe('global-key');
    expect(IPC.globalMouse).toBe('global-mouse');
    expect(IPC.setHitRegions).toBe('set-hit-regions');
    expect(IPC.importShiftFile).toBe('import-shift-file');
    expect(IPC.getShiftSchedule).toBe('get-shift-schedule');
    expect(IPC.setShiftSchedule).toBe('set-shift-schedule');
    expect(source).toContain("ipcRenderer.on('global-key'");
    expect(source).toContain("ipcRenderer.on('global-mouse'");
  });
});
