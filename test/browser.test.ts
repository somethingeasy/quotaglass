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

  it('prefers Edge over Chrome on Windows, falls back to Chrome, and finds per-user installs', () => {
    const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
    const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    const edge64 = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';
    assert.deepEqual(win([chrome, edge]), { path: edge, name: 'Microsoft Edge' });
    assert.deepEqual(win([chrome, edge, edge64]), { path: edge64, name: 'Microsoft Edge' });
    assert.deepEqual(win([chrome]), { path: chrome, name: 'Google Chrome' });
    const perUser = 'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
    assert.equal(win([perUser])?.path, perUser);
    assert.equal(win([perUser, edge])?.path, edge);
    const first = candidates({ platform: 'win32', env: { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)' }, exists: () => false });
    assert.deepEqual(first.slice(0, 2).map((c) => c.path), [edge64, edge]);
    assert.equal(first.findIndex((c) => c.name === 'Google Chrome') > first.findLastIndex((c) => c.name === 'Microsoft Edge'), true);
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
    const both = findBrowser({ platform: 'darwin', env: {}, exists: () => true });
    assert.equal(both?.name, 'Microsoft Edge');
    assert.ok(candidates({ platform: 'win32', env: {}, exists: () => false }).length === 0);
  });
  it('names browsers from their executable', () => {
    assert.equal(nameFromPath('C:\\x\\msedge.exe'), 'Microsoft Edge');
    assert.equal(nameFromPath('/usr/bin/google-chrome-stable'), 'Google Chrome');
    assert.equal(nameFromPath('/usr/bin/chromium-browser'), 'Chromium');
    assert.equal(nameFromPath('/x/brave'), 'Brave');
  });
});
