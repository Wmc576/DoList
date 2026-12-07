import log from 'electron-log';
import * as path from 'path';
import { app } from 'electron';
import { getSettings } from './store';

log.transports.file.resolvePathFn = () => path.join(app.getPath('userData'), 'logs', 'app.log');
log.transports.file.level = 'info';
// 单文件上限 2MB，超出后自动轮转，避免长期运行把磁盘写满
log.transports.file.maxSize = 2 * 1024 * 1024;

/**
 * 敏感信息脱敏：
 * - OpenAI 风格密钥 sk-xxx
 * - Bearer token
 * - JSON/表单里的 apiKey / token / password / secret 字段
 * - data:image/... base64 图片（体积大且含截图内容）
 */
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\bsk-[A-Za-z0-9_-]{12,}/g, 'sk-***'],
  [/(Bearer\s+)[A-Za-z0-9._-]{10,}/gi, '$1***'],
  [/("?(?:apiKey|api_key|token|password|secret|authorization)"?\s*[:=]\s*")([^"]{4,})(")/gi, '$1***$3'],
  [/("?(?:apiKey|api_key|token|password|secret|authorization)"?\s*[:=]\s*)([^\s,;}"']{4,})/gi, '$1***'],
  [/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/gi, 'data:image/***;base64,***'],
];

export function redact(text: string): string {
  let out = text;
  for (const [re, rep] of SECRET_PATTERNS) out = out.replace(re, rep);
  return out;
}

function stringify(detail: unknown): string {
  if (detail === undefined) return '';
  if (typeof detail === 'string') return detail;
  if (detail instanceof Error) return detail.stack || detail.message;
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

export function logEvent(level: 'INFO' | 'WARN' | 'ERROR', message: string, detail?: unknown) {
  const raw = `${message}${detail !== undefined ? ' ' + stringify(detail) : ''}`;
  const line = redact(raw);
  if (level === 'ERROR') log.error(line);
  else if (level === 'WARN') log.warn(line);
  else log.info(line);
}

export function getLogPath(): string {
  return path.join(app.getPath('userData'), 'logs', 'app.log');
}

/** 可选匿名遥测：仅在用户同意且配置端点时发送，失败静默 */
export function telemetry(event: string, payload?: Record<string, unknown>) {
  const s = getSettings();
  if (!s.telemetryEnabled || !s.telemetryEndpoint) return;
  const body = redact(JSON.stringify({ event, payload: payload || {}, at: Date.now(), version: app.getVersion() }));
  // 端点必须是 https，避免遥测数据明文外发
  let endpoint: URL;
  try {
    endpoint = new URL(s.telemetryEndpoint);
  } catch {
    return;
  }
  if (endpoint.protocol !== 'https:') return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  fetch(endpoint.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: controller.signal,
  })
    .catch(() => { /* 遥测失败不影响主流程 */ })
    .finally(() => clearTimeout(timer));
}
