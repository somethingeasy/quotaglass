import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { candidates, findBrowser, nameFromPath } from '../src/main/browser/locate';

describe('finding a Chrome / Edge', () => {
  const win = (existing: string[], extra: Partial<Parameters<typeof findBrowser>[0]> = {}) =>
    findBrowser({
      platform: 'win32',
      env: { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
      exists: (p) => existing.includes(p),
      ...extra,
    });

  it('prefers Chrome over Edge on Windows, and finds per-user installs', () => {
    const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    assert.deepEqual(win([edge, chrome]), { path: chrome, name: 'Google Chrome' });
    assert.deepEqual(win([edge]), { path: edge, name: 'Microsoft Edge' });
    const perUser = 'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
    assert.equal(win([perUser])?.path, perUser);
  });
  it('returns null when nothing is installed', () => {
    assert.equal(win([]), null);
  });
  it('honours a user supplied path first, but only if it exists', () => {
    const custom = 'D:\\tools\\chrome-win\\chrome.exe';
    const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    assert.deepEqual(win([custom, edge], { override: custom }), { path: custom, name: 'Google Chrome' });
    assert.equal(win([edge], { override: custom })?.path, edge);
  });
  it('searches PATH and the usual folders on Linux and the app bundles on macOS', () => {
    const l = findBrowser({ platform: 'linux', env: { PATH: '/opt/x:/usr/bin' }, exists: (p) => p === '/usr/bin/chromium' });
    assert.deepEqual(l, { path: '/usr/bin/chromium', name: 'Chromium' });
    const m = findBrowser({ platform: 'darwin', env: {}, exists: (p) => p.includes('Microsoft Edge') });
    assert.equal(m?.name, 'Microsoft Edge');
    assert.ok(candidates({ platform: 'win32', env: {}, exists: () => false }).length === 0);
  });
  it('names browsers from their executable', () => {
    assert.equal(nameFromPath('C:\\x\\msedge.exe'), 'Microsoft Edge');
    assert.equal(nameFromPath('/usr/bin/google-chrome-stable'), 'Google Chrome');
    assert.equal(nameFromPath('/usr/bin/chromium-browser'), 'Chromium');
    assert.equal(nameFromPath('/x/brave'), 'Brave');
  });
});
