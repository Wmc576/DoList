import { execFile } from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { logEvent } from './logger';

const WINDOWS_OCR_TIMEOUT = 12000;
const TESSERACT_TIMEOUT = 45000;
/** 整个识别链路的总预算，超时后必须真正停止后续步骤 */
const TOTAL_BUDGET = 60000;

function normalize(text: string): string {
  return text.trim()
    .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/([\u4e00-\u9fa5])\s+(?=\d)/g, '$1')
    .replace(/(\d)\s+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/(\d)\s+(?=\d)/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');
}

/** OCR 后处理：去页码、统一日期符号、清理孤立噪声行 */
export function postProcessOcr(text: string): string {
  return text
    .replace(/第\s*\d{1,3}\s*页(?:\s*共\s*\d{1,3}\s*页?)?/g, '')
    .replace(/^\s*\d{1,3}\s*$/gm, '')
    .replace(/(\d{1,2})\s*\/\s*(\d{1,2})/g, '$1-$2')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 保留行列结构：Tab 表示不同列，换行表示不同行 */
function normalizeLayout(text: string): string {
  return text.replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\u00a0/g, ' ').replace(/[ \t]+$/, ''))
    .filter((line) => line.trim())
    .join('\n')
    .trim();
}

/** 临时图片名加随机后缀，避免同一毫秒两次识别互相覆盖删除 */
function imagePath(dataUrl: string): string | null {
  const match = /^data:image\/[a-zA-Z+]+;base64,(.*)$/.exec(dataUrl);
  if (!match) return null;
  const tmpDir = path.join(app.getPath('userData'), 'ocr-tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const file = path.join(tmpDir, `shot-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.png`);
  fs.writeFileSync(file, Buffer.from(match[1], 'base64'));
  return file;
}

function removeQuietly(file: string | null) {
  if (!file) return;
  try { fs.unlinkSync(file); } catch { /* 已被删除 */ }
}

interface Cancelable<T> {
  promise: Promise<T>;
  cancel(): void;
}

/** Windows 内置 OCR：超时/取消时真正 kill 子进程，而不是假装超时 */
function windowsOcr(dataUrl: string, layout: boolean): Cancelable<string> {
  let child: ReturnType<typeof execFile> | null = null;
  let settled = false;
  let timer: NodeJS.Timeout | null = null;
  let file: string | null = null;

  const promise = new Promise<string>((resolve) => {
    const finish = (value: string) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      removeQuietly(file);
      resolve(value);
    };
    try {
      file = imagePath(dataUrl);
      if (!file) { finish(''); return; }
      const script = app.isPackaged
        ? path.join(process.resourcesPath, 'app.asar.unpacked', 'assets/ocr.ps1')
        : path.join(__dirname, '../../assets/ocr.ps1');
      const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ImagePath', file];
      if (layout) args.push('-Layout');
      child = execFile('powershell.exe', args,
        { timeout: WINDOWS_OCR_TIMEOUT, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', windowsHide: true },
        (err, stdout, stderr) => {
          if (err) logEvent('WARN', 'windows OCR failed', String(stderr || err.message).slice(0, 200));
          finish(err ? '' : postProcessOcr(layout ? normalizeLayout(stdout || '') : normalize(stdout || '')));
        });
      child.on('error', () => finish(''));
      timer = setTimeout(() => {
        // 兜底：execFile 的 timeout 在某些环境下不会触发，这里强制终止
        if (!settled && child) { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
        finish('');
      }, WINDOWS_OCR_TIMEOUT + 1000);
    } catch (e: unknown) {
      logEvent('WARN', 'windows OCR error', e instanceof Error ? e.message : String(e));
      finish('');
    }
  });

  return {
    promise,
    cancel() {
      if (settled) return;
      if (timer) clearTimeout(timer);
      try { child?.kill('SIGKILL'); } catch { /* ignore */ }
      settled = true;
      removeQuietly(file);
    },
  };
}

/** Tesseract 兜底：超时后终止 worker，避免后台继续吃 CPU */
function tesseractOcr(dataUrl: string, layout: boolean): Cancelable<string> {
  let cancelled = false;
  let terminate: (() => Promise<void>) | null = null;
  let file: string | null = null;
  let timer: NodeJS.Timeout | null = null;

  const promise = new Promise<string>((resolve) => {
    const finish = (value: string) => {
      if (timer) clearTimeout(timer);
      removeQuietly(file);
      resolve(value);
    };
    (async () => {
      try {
        file = imagePath(dataUrl);
        if (!file) { finish(''); return; }
        const buffer = fs.readFileSync(file);
        const { createWorker } = await import('tesseract.js');
        if (cancelled) { finish(''); return; }
        const worker = await createWorker('chi_sim+eng', 1, { logger: () => {} });
        terminate = async () => { try { await worker.terminate(); } catch { /* ignore */ } };
        if (cancelled) { await terminate(); finish(''); return; }
        timer = setTimeout(() => {
          void terminate?.();
          finish('');
        }, TESSERACT_TIMEOUT);
        const result = await worker.recognize(buffer);
        const text = result.data.text || '';
        await terminate();
        terminate = null;
        finish(postProcessOcr(layout ? normalizeLayout(text) : normalize(text)));
      } catch (e: unknown) {
        logEvent('WARN', 'tesseract OCR failed', String(e instanceof Error ? e.message : e).slice(0, 200));
        finish('');
      }
    })();
  });

  return {
    promise,
    cancel() {
      cancelled = true;
      if (timer) clearTimeout(timer);
      void terminate?.();
      removeQuietly(file);
    },
  };
}

/**
 * 识别图片文字。主进程侧带真实超时：任一步超时都会 kill 子进程 / 终止 worker，
 * 不会出现"界面已提示失败但后台仍在跑"的情况。
 */
export async function recognizeImage(dataUrl: string, options?: { preserveLayout?: boolean; signal?: AbortSignal }): Promise<string> {
  const layout = !!options?.preserveLayout;
  const signal = options?.signal;
  if (signal?.aborted) return '';

  const deadline = Date.now() + TOTAL_BUDGET;
  const active: Cancelable<string>[] = [];
  const onAbort = () => { for (const job of active) job.cancel(); };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const primary = windowsOcr(dataUrl, layout);
    active.push(primary);
    const primaryText = await primary.promise;
    if (primaryText) return primaryText;
    if (Date.now() > deadline || signal?.aborted) return '';
    const fallback = tesseractOcr(dataUrl, layout);
    active.push(fallback);
    return await fallback.promise;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/** 清理可能残留的 OCR 临时文件（启动时调用一次） */
export function cleanOcrTemp(): void {
  try {
    const dir = path.join(app.getPath('userData'), 'ocr-tmp');
    if (!fs.existsSync(dir)) return;
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      try {
        if (fs.statSync(full).mtimeMs < cutoff) fs.unlinkSync(full);
      } catch { /* 单个文件失败不影响整体清理 */ }
    }
  } catch (e: unknown) {
    logEvent('WARN', 'ocr temp cleanup failed', e instanceof Error ? e.message : String(e));
  }
}
