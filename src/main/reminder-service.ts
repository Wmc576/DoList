import { execFile } from 'child_process';
import { Notification, shell } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { getSettings } from './store';

export function playReminderSound(): void {
  const s = getSettings();
  if (!s.soundEnabled) return;
  const level = s.soundVolume >= 0.75 ? 'high' : s.soundVolume >= 0.35 ? 'mid' : 'low';
  const wav = path.join(__dirname, '../../assets/sounds', `${level}.wav`);
  if (fs.existsSync(wav)) {
    execFile('powershell.exe', ['-NoProfile', '-Command', `(New-Object System.Media.SoundPlayer '${wav}').PlaySync()`], () => {});
  } else shell.beep();
}

export function systemNotify(title: string, body: string): void {
  playReminderSound();
  if (Notification.isSupported()) new Notification({ title, body }).show();
}
