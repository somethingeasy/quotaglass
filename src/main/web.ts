import { BrowserWindow, session, type Cookie, type Session } from 'electron';
import { ProviderFailure, type GrokPage, type WebBridge } from './providers/types';
import { scrapeGrokDashboard, serializeCookies, type PageDriver } from './grokScrape';
import { DEEPSEEK_TOKEN_JS, sites } from './sites';
import { grokDashboardViaBrowser } from './browser/session';
import type { StoredCookie } from '../shared/sessionImport';
import { chromeUserAgent } from './ua';

/**
 * Embedded-window sign-in: the last-resort fallback behind the browser sign-in (see browser/login.ts).
 * Cloudflare often refuses to complete its "verify you are human" check inside an Electron window, so for Grok
 * this route can get stuck; the settings page says so. Both flows use throw-away in-memory partitions (no "persist:" prefix), so Chromium writes
 * no cookies / localStorage to disk. What we keep is only the minimum needed to read the data, and it is
 * stored encrypted by SecretStore (OS keychain / DPAPI / libsecret):
 *   DeepSeek  the platform bearer token (from localStorage.userToken)
 *   Grok      the grok.com / x.ai cookie jar
 */

export interface LoginOutcome {
  ok: boolean;
  message: string;
  /** the value to store as a secret */
  secret?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function freshSession(tag: string, userAgent?: string | null): Session {
  const ses = session.fromPartition(`qg-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  ses.setUserAgent(userAgent || chromeUserAgent(), 'en-US,en;q=0.9');
  return ses;
}

interface LoginSpec {
  title: string;
  url: string;
  /** resolves to the secret once the session looks signed in, otherwise null */
  probe(win: BrowserWindow, ses: Session): Promise<string | null>;
  /** last chance when the user closes the window / presses "I'm signed in" */
  finalProbe?: (win: BrowserWindow, ses: Session) => Promise<string | null>;
}

let active: { win: BrowserWindow; finish: () => void } | null = null;

export function finishActiveLogin() {
  active?.finish();
}

export function activeLoginOpen() {
  return active !== null;
}

function runLogin(spec: LoginSpec, parent: BrowserWindow | null): Promise<LoginOutcome> {
  if (active) {
    active.win.focus();
    return Promise.resolve({ ok: false, message: 'A sign-in window is already open' });
  }
  const ses = freshSession('login');
  const win = new BrowserWindow({
    width: 480,
    height: 760,
    title: spec.title,
    autoHideMenuBar: true,
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    alwaysOnTop: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);

  return new Promise<LoginOutcome>((resolve) => {
    let done = false;
    let timer: NodeJS.Timeout | null = null;
    const settle = (o: LoginOutcome) => {
      if (done) return;
      done = true;
      if (timer) clearInterval(timer);
      active = null;
      if (!win.isDestroyed()) win.destroy();
      void ses.clearStorageData().catch(() => undefined);
      resolve(o);
    };
    const attempt = async (final: boolean) => {
      if (done || win.isDestroyed()) return;
      try {
        const probe = final ? (spec.finalProbe ?? spec.probe) : spec.probe;
        const secret = await probe(win, ses);
        if (secret) settle({ ok: true, message: 'ok', secret });
      } catch {
        /* page still loading */
      }
    };
    active = {
      win,
      finish: () => {
        void attempt(true).then(() => settle({ ok: false, message: 'Not signed in yet' }));
      },
    };
    win.on('close', (e) => {
      if (done) return;
      e.preventDefault();
      void attempt(true).then(() => settle({ ok: false, message: 'Sign-in window closed' }));
    });
    timer = setInterval(() => void attempt(false), 1500);
    setTimeout(() => settle({ ok: false, message: 'Sign-in timed out' }), 10 * 60_000);
    void win.loadURL(spec.url).catch((e) => settle({ ok: false, message: `Cannot open ${spec.url}: ${(e as Error).message}` }));
  });
}

export function loginDeepSeek(parent: BrowserWindow | null): Promise<LoginOutcome> {
  const deepseek = sites().deepseek;
  const probe = async (win: BrowserWindow) => {
    if (!deepseek.host.test(new URL(win.webContents.getURL() || 'about:blank').hostname)) return null;
    return (await win.webContents.executeJavaScript(DEEPSEEK_TOKEN_JS, true)) as string | null;
  };
  return runLogin({ title: 'DeepSeek', url: deepseek.signInUrl, probe }, parent);
}

async function grokCookieJar(ses: Session): Promise<StoredCookie[]> {
  const host = sites().grok.host;
  const all = await ses.cookies.get({});
  return all.filter((c) => host.test((c.domain ?? '').replace(/^\./, ''))) as StoredCookie[];
}

export function loginGrok(parent: BrowserWindow | null): Promise<LoginOutcome> {
  const grokSite = sites().grok;
  const finalProbe = async (_win: BrowserWindow, ses: Session) => {
    const jar = await grokCookieJar(ses);
    return jar.some((c) => c.name === 'sso') ? serializeCookies(jar) : null;
  };
  const probe = async (win: BrowserWindow, ses: Session) => {
    const url = new URL(win.webContents.getURL() || 'about:blank');
    if (!grokSite.host.test(url.hostname) || /sign-?in|login/.test(url.pathname)) return null;
    return finalProbe(win, ses);
  };
  return runLogin({ title: 'Grok', url: grokSite.signInUrl, probe, finalProbe }, parent);
}

async function restoreCookies(ses: Session, json: string) {
  let list: StoredCookie[];
  try {
    list = JSON.parse(json) as StoredCookie[];
  } catch {
    throw new ProviderFailure('auth', 'Grok: stored session is unreadable');
  }
  for (const c of list) {
    const host = (c.domain ?? 'grok.com').replace(/^\./, '');
    try {
      await ses.cookies.set({
        url: `${/^(127\.0\.0\.1|localhost)$/.test(host) ? 'http' : 'https'}://${host}${c.path ?? '/'}`,
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path ?? '/',
        secure: c.secure ?? true,
        httpOnly: c.httpOnly,
        expirationDate: c.expirationDate,
        sameSite: c.sameSite,
      });
    } catch {
      /* skip cookies Chromium rejects */
    }
  }
}

const FETCH_JSON_JS = (path: string) =>
  `fetch(${JSON.stringify(path)}, { credentials: 'include', headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null)`;

/** Hidden Electron window: used when no Chrome / Edge is installed. */
async function grokDashboardViaElectron(cookiesJson: string, signal: AbortSignal, userAgent: string | null): Promise<GrokPage> {
  const ses = freshSession('grok', userAgent);
  await restoreCookies(ses, cookiesJson);
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  const abort = () => win.destroy();
  signal.addEventListener('abort', abort);
  const driver: PageDriver = {
    open: (url) => win.loadURL(url),
    url: async () => (win.isDestroyed() ? '' : win.webContents.getURL()),
    text: () => win.webContents.executeJavaScript('document.body ? document.body.innerText : ""', true) as Promise<string>,
    fetchJson: (path) => win.webContents.executeJavaScript(FETCH_JSON_JS(path), true) as Promise<unknown>,
    cookies: () => grokCookieJar(ses),
  };
  try {
    return await scrapeGrokDashboard(driver, { dashboardUrl: sites().grok.dashboardUrl });
  } finally {
    signal.removeEventListener('abort', abort);
    if (!win.isDestroyed()) win.destroy();
    void ses.clearStorageData().catch(() => undefined);
  }
}

/**
 * Background refresh of the Grok dashboard. Preferred: a headless copy of the user's own Chrome / Edge (the
 * same engine and, when known, the same user agent the sign-in happened in, which is what Cloudflare's
 * clearance cookie is bound to). Falls back to a hidden Electron window if no browser is installed or it will not start.
 */
export function createWebBridge(browserExe: () => string | null, extraArgs: () => string[] = () => []): WebBridge {
  return {
    async grokDashboard(cookiesJson, signal, userAgent) {
      const exe = browserExe();
      if (exe) {
        try {
          return await grokDashboardViaBrowser(cookiesJson, userAgent, signal, { exe, sites: sites(), extraArgs: extraArgs() });
        } catch (e) {
          if (e instanceof ProviderFailure) throw e;
          console.error('headless browser refresh failed, using the embedded window', (e as Error).message);
        }
      }
      return grokDashboardViaElectron(cookiesJson, signal, userAgent);
    },
  };
}
