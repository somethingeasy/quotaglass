import { Browser } from './cdp';
import type { Probed } from './session';

export interface BrowserLoginSpec {
  exe: string;
  url: string;
  extraArgs?: string[];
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

/**
 * Opens the sign-in page in a real Edge (or Chrome) window with its own temporary profile and polls it over CDP
 * until the session shows up. The user does the sign-in (and any Cloudflare check) in that window; the window
 * is closed as soon as the secret has been read, and the profile directory is deleted.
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
      b = await Browser.launch({ exe: spec.exe, url: spec.url, extraArgs: spec.extraArgs });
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
