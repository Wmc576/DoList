import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

/**
 * 产品每次改名（待办提醒 → 校园待办提醒 → 智序）后，Electron 的 userData 目录会跟着改，
 * 老用户升级上来会看到「待办全没了」。这里在创建 store 之前把旧目录整体接管，
 * 保证待办、设置、课表、密钥全部原样续用。
 *
 * 必须作为 index.ts 的第一个 import，否则 electron-store 会先按新名字建目录。
 */
const LEGACY_APP_NAMES = ['校园待办提醒', '待办提醒', 'school-todo-reminder'];

function adoptLegacyUserData(): void {
  let appData: string;
  try {
    appData = app.getPath('appData');
  } catch {
    return;
  }
  const current = path.join(appData, app.getName());
  if (fs.existsSync(current)) return; // 新目录已存在，说明已迁移过或是全新安装

  for (const legacyName of LEGACY_APP_NAMES) {
    const legacy = path.join(appData, legacyName);
    if (legacy === current || !fs.existsSync(legacy)) continue;
    try {
      fs.renameSync(legacy, current);
      return;
    } catch {
      // 目录被占用时退化为复制，宁可多占一份空间也不能丢数据
      try {
        fs.cpSync(legacy, current, { recursive: true });
        return;
      } catch {
        /* 两种方式都失败则放弃，让 store 走全新目录 */
      }
    }
  }
}

adoptLegacyUserData();
