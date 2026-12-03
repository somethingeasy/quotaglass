import path from 'node:path';

export interface BrowserInfo {
  path: string;
  name: string;
}

interface Candidate {
  name: string;
  path: string;
}

export interface LocateDeps {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  exists(p: string): boolean;
  /** user-chosen executable, tried first */
  override?: string;
}

const WIN_APPS: { name: string; rel: string }[] = [
  { name: 'Google Chrome', rel: 'Google\\Chrome\\Application\\chrome.exe' },
  { name: 'Microsoft Edge', rel: 'Microsoft\\Edge\\Application\\msedge.exe' },
  { name: 'Brave', rel: 'BraveSoftware\\Brave-Browser\\Application\\brave.exe' },
];

const MAC_APPS: Candidate[] = [
  { name: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
  { name: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
  { name: 'Brave', path: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' },
  { name: 'Chromium', path: '/Applications/Chromium.app/Contents/MacOS/Chromium' },
];

const LINUX_BINS: { name: string; bin: string }[] = [
  { name: 'Google Chrome', bin: 'google-chrome-stable' },
  { name: 'Google Chrome', bin: 'google-chrome' },
  { name: 'Microsoft Edge', bin: 'microsoft-edge-stable' },
  { name: 'Microsoft Edge', bin: 'microsoft-edge' },
  { name: 'Brave', bin: 'brave-browser' },
  { name: 'Chromium', bin: 'chromium' },
  { name: 'Chromium', bin: 'chromium-browser' },
];

export function nameFromPath(p: string): string {
  const base = path.basename(p.replace(/\\/g, '/')).toLowerCase();
  if (base.includes('msedge') || base.includes('edge')) return 'Microsoft Edge';
  if (base.includes('chrome') && !base.includes('chromium')) return 'Google Chrome';
  if (base.includes('brave')) return 'Brave';
  if (base.includes('chromium')) return 'Chromium';
  return path.basename(p);
}

export function candidates(d: LocateDeps): Candidate[] {
  const out: Candidate[] = [];
  if (d.platform === 'win32') {
    const roots = [d.env['ProgramFiles'], d.env['ProgramFiles(x86)'], d.env['ProgramW6432'], d.env['LOCALAPPDATA']].filter((r): r is string => !!r);
    for (const app of WIN_APPS) for (const root of [...new Set(roots)]) out.push({ name: app.name, path: `${root.replace(/[\\/]+$/, '')}\\${app.rel}` });
  } else if (d.platform === 'darwin') {
    out.push(...MAC_APPS);
  } else {
    const dirs = (d.env['PATH'] ?? '').split(':').filter(Boolean);
    for (const dir of [...dirs, '/usr/bin', '/usr/local/bin', '/snap/bin', '/opt/google/chrome']) {
      for (const b of LINUX_BINS) out.push({ name: b.name, path: `${dir}/${b.bin}` });
    }
  }
  return out;
}

/** Chrome first, then Edge (present on every Windows 10/11), then other Chromium builds. */
export function findBrowser(d: LocateDeps): BrowserInfo | null {
  if (d.override && d.exists(d.override)) return { path: d.override, name: nameFromPath(d.override) };
  for (const c of candidates(d)) if (d.exists(c.path)) return { path: c.path, name: c.name };
  return null;
}
