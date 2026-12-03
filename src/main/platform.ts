import type { WindowMaterial, WindowMode } from '../shared/types';

/** Must equal `appId` in electron-builder.yml: Windows ties toast notifications and the taskbar identity to it. */
export const APP_USER_MODEL_ID = 'app.quotaglass';

export type Material = 'acrylic' | 'mica' | 'none';

/** Windows build number from `os.release()` ("10.0.22631"); 0 elsewhere. */
export function winBuild(platform: string, release: string): number {
  if (platform !== 'win32') return 0;
  return Number(release.split('.')[2] ?? 0) || 0;
}

/** `backgroundMaterial` needs Windows 11 22H2 (build 22621); older systems get the translucent CSS fallback. */
export const MIN_MATERIAL_BUILD = 22621;

export function resolveMaterial(pref: WindowMaterial, platform: string, build: number): Material {
  if (platform !== 'win32' || build < MIN_MATERIAL_BUILD) return 'none';
  if (pref === 'none') return 'none';
  if (pref === 'mica') return 'mica';
  return 'acrylic';
}

export interface LoginItem {
  openAtLogin: boolean;
  path: string;
  args: string[];
}

/**
 * Login-item registration for Windows (registry Run key). A portable build runs from a temp dir, so it must register the
 * original exe (`PORTABLE_EXECUTABLE_FILE`) rather than `process.execPath`.
 */
export function loginItem(enabled: boolean, execPath: string, env: Record<string, string | undefined>): LoginItem {
  return { openAtLogin: enabled, path: env.PORTABLE_EXECUTABLE_FILE || execPath, args: ['--hidden'] };
}

/** Only these modes touch z-order; `desktop` is a Windows-only experiment and behaves like `normal` elsewhere. */
export function effectiveMode(mode: WindowMode, platform: string): WindowMode {
  return mode === 'desktop' && platform !== 'win32' ? 'normal' : mode;
}

/** Native HWND bytes (little-endian pointer from `BrowserWindow.getNativeWindowHandle()`) as a decimal string. */
export function hwndFromBuffer(buf: Buffer): string {
  return buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : String(buf.readUInt32LE(0));
}

/**
 * PowerShell that sends one window to the bottom of the z-order without activating it (HWND_BOTTOM, SWP_NOSIZE|NOMOVE|NOACTIVATE).
 * Electron has no API for "below everything", so "pin to desktop" is done with a one-shot user32 call.
 */
export function sendToBottomScript(hwnd: string): string {
  if (!/^\d+$/.test(hwnd)) throw new Error('invalid hwnd');
  return [
    `Add-Type -Name W -Namespace Q -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);'`,
    `[Q.W]::SetWindowPos([IntPtr]${hwnd}, [IntPtr]1, 0, 0, 0, 0, 0x13) | Out-Null`,
  ].join('; ');
}
