import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';
import { logEvent } from './logger';

const WINDOWS_OCR_TIMEOUT = 12000;
const TESSERACT_TIMEOUT = 45000;

function normalize(text: string): string {
  return text.trim()
    .replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/([\u4e00-\u9fa5])\s+(?=\d)/g, '$1')
    .replace(/(\d)\s+(?=[\u4e00-\u9fa5])/g, '$1')
    .replace(/(\d)\s+(?=\d)/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise(resolve => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; resolve(fallback); } }, ms);
    promise.then(value => { if (!done) { done = true; clearTimeout(timer); resolve(value); } })
      .catch(() => { if (!done) { done = true; clearTimeout(timer); resolve(fallback); } });
  });
}

function imagePath(dataUrl: string): string | null {
  const match = /^data:image\/[a-zA-Z+]+;base64,(.*)$/.exec(dataUrl);
  if (!match) return null;
  const tmpDir = path.join(app.getPath('userData'), 'ocr-tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const file = path.join(tmpDir, `shot-${Date.now()}.png`);
  fs.writeFileSync(file, Buffer.from(match[1], 'base64'));
  return file;
}

function windowsOcr(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    try {
      const file = imagePath(dataUrl);
      if (!file) { resolve(''); return; }
      const script = app.isPackaged
        ? path.join(process.resourcesPath, 'app.asar.unpacked', 'assets/ocr.ps1')
        : path.join(__dirname, '../../assets/ocr.ps1');
      const child = execFile('powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-ImagePath', file],
        { timeout: WINDOWS_OCR_TIMEOUT, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', windowsHide: true },
        (err, stdout, stderr) => {
          try { fs.unlinkSync(file); } catch { /* ignore */ }
          if (err) logEvent('WARN', 'windows OCR failed', String(stderr || err.message).slice(0, 200));
          resolve(err ? '' : normalize(stdout || ''));
        });
      child.on('error', () => { try { fs.unlinkSync(file); } catch { /* ignore */ } resolve(''); });
    } catch (e: any) {
      logEvent('WARN', 'windows OCR error', e.message);
      resolve('');
    }
  });
}

async function tesseractOcr(dataUrl: string): Promise<string> {
  let file: string | null = null;
  try {
    file = imagePath(dataUrl);
    if (!file) return '';
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('chi_sim+eng', 1, { logger: () => {} });
    try {
      const result = await worker.recognize(fs.readFileSync(file));
      return normalize(result.data.text || '');
    } finally {
      await worker.terminate();
    }
  } catch (e: any) {
    logEvent('WARN', 'tesseract OCR failed', String(e?.message || e).slice(0, 200));
    return '';
  } finally {
    if (file) { try { fs.unlinkSync(file); } catch { /* ignore */ } }
  }
}

export async function recognizeImage(dataUrl: string): Promise<string> {
  const primary = await withTimeout(windowsOcr(dataUrl), WINDOWS_OCR_TIMEOUT + 1500, '');
  if (primary) return primary;
  return withTimeout(tesseractOcr(dataUrl), TESSERACT_TIMEOUT, '');
}
