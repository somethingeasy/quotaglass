import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loginItem } from './platform';

const desktopFile = () => path.join(os.homedir(), '.config', 'autostart', 'quotaglass.desktop');

export function setAutoLaunch(enabled: boolean) {
  if (process.platform === 'linux') {
    const file = desktopFile();
    if (!enabled) {
      fs.rmSync(file, { force: true });
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const exec = process.env.APPIMAGE ?? process.execPath;
    fs.writeFileSync(
      file,
      `[Desktop Entry]\nType=Application\nName=QuotaGlass\nExec="${exec}" --hidden\nX-GNOME-Autostart-enabled=true\n`,
    );
    return;
  }
  const item = loginItem(enabled, process.execPath, process.env);
  app.setLoginItemSettings(process.platform === 'win32' ? item : { openAtLogin: item.openAtLogin, args: item.args });
}

export function getAutoLaunch(): boolean {
  if (process.platform === 'linux') return fs.existsSync(desktopFile());
  if (process.platform === 'win32') {
    const item = loginItem(true, process.execPath, process.env);
    return app.getLoginItemSettings({ path: item.path, args: item.args }).openAtLogin;
  }
  return app.getLoginItemSettings().openAtLogin;
}
