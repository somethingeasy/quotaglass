import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { APP_USER_MODEL_ID, effectiveMode, hwndFromBuffer, loginItem, resolveMaterial, sendToBottomScript, winBuild } from '../src/main/platform';
import { readFileSync } from 'node:fs';

describe('windows material', () => {
  it('parses the build number from os.release()', () => {
    assert.equal(winBuild('win32', '10.0.22631'), 22631);
    assert.equal(winBuild('win32', '10.0.19045'), 19045);
    assert.equal(winBuild('linux', '6.1.0'), 0);
    assert.equal(winBuild('win32', 'weird'), 0);
  });
  it('Windows 11 22H2+ gets acrylic by default; mica and none are honoured', () => {
    assert.equal(resolveMaterial('auto', 'win32', 22631), 'acrylic');
    assert.equal(resolveMaterial('acrylic', 'win32', 22621), 'acrylic');
    assert.equal(resolveMaterial('mica', 'win32', 26100), 'mica');
    assert.equal(resolveMaterial('none', 'win32', 26100), 'none');
  });
  it('Windows 10 and Windows 11 21H2 degrade gracefully to translucent', () => {
    assert.equal(resolveMaterial('auto', 'win32', 19045), 'none');
    assert.equal(resolveMaterial('mica', 'win32', 22000), 'none');
  });
  it('other platforms never use a Windows material', () => {
    assert.equal(resolveMaterial('auto', 'darwin', 0), 'none');
    assert.equal(resolveMaterial('acrylic', 'linux', 0), 'none');
  });
});

describe('autostart', () => {
  it('registers the installed exe with --hidden', () => {
    assert.deepEqual(loginItem(true, 'C:\\Users\\a\\AppData\\Local\\Programs\\QuotaGlass\\QuotaGlass.exe', {}), {
      openAtLogin: true,
      path: 'C:\\Users\\a\\AppData\\Local\\Programs\\QuotaGlass\\QuotaGlass.exe',
      args: ['--hidden'],
    });
  });
  it('a portable build registers the original exe, not the temp extraction', () => {
    const it = loginItem(true, 'C:\\Temp\\x\\QuotaGlass.exe', { PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\QuotaGlass-portable.exe' });
    assert.equal(it.path, 'D:\\Tools\\QuotaGlass-portable.exe');
    assert.equal(loginItem(false, 'a', {}).openAtLogin, false);
  });
});

describe('window mode', () => {
  it('"desktop" is Windows-only and degrades to normal elsewhere', () => {
    assert.equal(effectiveMode('desktop', 'win32'), 'desktop');
    assert.equal(effectiveMode('desktop', 'linux'), 'normal');
    assert.equal(effectiveMode('top', 'darwin'), 'top');
  });
  it('reads a 64-bit and 32-bit HWND buffer', () => {
    const b64 = Buffer.alloc(8);
    b64.writeBigUInt64LE(0x3a0c42n);
    assert.equal(hwndFromBuffer(b64), String(0x3a0c42));
    const b32 = Buffer.alloc(4);
    b32.writeUInt32LE(0x1234);
    assert.equal(hwndFromBuffer(b32), String(0x1234));
  });
  it('builds a send-to-bottom script and refuses non-numeric handles', () => {
    const s = sendToBottomScript('3801154');
    assert.match(s, /SetWindowPos\(\[IntPtr\]3801154, \[IntPtr\]1, 0, 0, 0, 0, 0x13\)/);
    assert.throws(() => sendToBottomScript('1; calc'));
  });
});

describe('packaging config', () => {
  const yml = readFileSync('electron-builder.yml', 'utf8');
  it('the AppUserModelID used for toasts equals the builder appId', () => {
    assert.match(yml, new RegExp(`^appId: ${APP_USER_MODEL_ID.replace('.', '\\.')}$`, 'm'));
  });
  it('NSIS is a per-user, non-one-click installer with shortcuts', () => {
    assert.match(yml, /oneClick: false/);
    assert.match(yml, /perMachine: false/);
    assert.match(yml, /createStartMenuShortcut: true/);
  });
});
