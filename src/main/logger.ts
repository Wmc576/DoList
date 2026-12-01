import log from 'electron-log';
import * as path from 'path';
import { app } from 'electron';
import { getSettings } from './store';

log.transports.file.resolvePathFn = () => path.join(app.getPath('userData'), 'logs', 'app.log');
log.transports.file.level = 'info';

export function logEvent(level: 'INFO' | 'WARN' | 'ERROR', message: string, detail?: any) {
  const line = `${message}${detail !== undefined ? ' ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`;
  if (level === 'ERROR') log.error(line);
  else if (level === 'WARN') log.warn(line);
  else log.info(line);
}

export function getLogPath(): string {
  return path.join(app.getPath('userData'), 'logs', 'app.log');
}

/** 可选匿名遥测：仅在用户同意且配置端点时发送，失败静默 */
export function telemetry(event: string, payload?: Record<string, any>) {
  const s = getSettings();
  if (!s.telemetryEnabled || !s.telemetryEndpoint) return;
  const body = JSON.stringify({ event, payload: payload || {}, at: Date.now(), version: app.getVersion() });
  fetch(s.telemetryEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    .catch(() => { /* 遥测失败不影响主流程 */ });
}
