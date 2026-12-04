import path from 'node:path';
import { Browser, rmProfile } from './cdp';
import type { Probed } from './session';

export interface BrowserLoginSpec {
  exe: string;
  url: string;
  extraArgs?: string[];
  /** persistent profile for the sign-in window, so cookies and history survive between sign-ins */
  userDataDir?: string;
  probe(b: Browser): Promise<Probed | null>;
  pollMs?: number;
  timeoutMs?: number;
}

export interface BrowserLoginResult {
  ok: boolean;
  /** 'ok' | 'cancelled' | 'browser-closed' | 'timeout' | 'start-failed: …' */
  message: string;
  secret?: string;
  userAgent?: string;
}

export interface LoginHandle {
  cancel(): void;
  /** "I have signed in": probe right now instead of waiting for the next tick */
  poke(): void;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One profile per service under the app data folder, so the two sign-ins never fight over a profile lock. */
export function loginProfileDir(userData: string, id: string): string {
  return path.join(userData, 'browser-profiles', id);
}

/** Deletes the saved sign-in profile (cookies, history) of one service; used on sign-out. */
export function removeLoginProfile(userData: string, id: string): Promise<void> {
  return rmProfile(loginProfileDir(userData, id));
}

/**
 * Opens the sign-in page in a real Edge (or Chrome) window and polls it over CDP until the session shows up.
 * With `userDataDir` the window uses that persistent profile (kept between sign-ins, removed on sign-out);
 * without it a temporary profile is used and deleted. The user does the sign-in (and any Cloudflare check) in
 * that window; the window is closed as soon as the secret has been read.
 */
export function loginWithBrowser(spec: BrowserLoginSpec): { handle: LoginHandle; done: Promise<BrowserLoginResult> } {
  let cancelled = false;
  let wake: (() => void) | null = null;
  const handle: LoginHandle = {
    cancel: () => {
      cancelled = true;
      wake?.();
    },
    poke: () => wake?.(),
  };
  const done = (async (): Promise<BrowserLoginResult> => {
    let b: Browser;
    try {
      b = await Browser.launch({ exe: spec.exe, url: spec.url, extraArgs: spec.extraArgs, userDataDir: spec.userDataDir, hideAutomation: true });
    } catch (e) {
      return { ok: false, message: `start-failed: ${(e as Error).message}` };
    }
    try {
      const deadline = Date.now() + (spec.timeoutMs ?? 10 * 60_000);
      while (Date.now() < deadline) {
        if (cancelled) return { ok: false, message: 'cancelled' };
        if (b.gone) return { ok: false, message: 'browser-closed' };
        try {
          const found = await spec.probe(b);
          if (found) {
            const userAgent = await b.version().then((v) => v.userAgent).catch(() => undefined);
            return { ok: true, message: 'ok', secret: found.secret, userAgent };
          }
        } catch {
          /* page navigating, or window just closed */
        }
        await Promise.race([sleep(spec.pollMs ?? 1500), new Promise<void>((r) => (wake = r))]);
        wake = null;
      }
      return { ok: false, message: 'timeout' };
    } finally {
      await b.close().catch(() => undefined);
    }
  })();
  return { handle, done };
}
