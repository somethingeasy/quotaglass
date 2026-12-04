import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * A very small Chrome DevTools Protocol client (no dependencies). It starts a Chromium-based browser
 * (Chrome / Edge / Brave) with a throw-away profile and `--remote-debugging-port=0`, finds the port from the
 * DevToolsActivePort file Chromium writes, and talks to it over a WebSocket (Node's global WebSocket).
 * Only a few commands are needed: list pages, evaluate JS, read / write cookies, navigate.
 */

export interface CdpCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  /** seconds since epoch, -1 for session cookies */
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  session?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export interface CdpCookieParam {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  url?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export interface LaunchOptions {
  exe: string;
  url?: string;
  headless?: boolean;
  extraArgs?: string[];
  startupTimeoutMs?: number;
  /** Reuse this profile directory (created if missing) and keep it after close. Without it a throw-away profile is used and deleted. */
  userDataDir?: string;
}

export interface TargetInfo {
  targetId: string;
  type: string;
  url: string;
  title: string;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const live = new Set<Browser>();

/** Closes every browser this process started (called on app quit). */
export async function closeAllBrowsers(): Promise<void> {
  await Promise.all([...live].map((b) => b.close().catch(() => undefined)));
}

class Socket {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  closed = false;
  onClose: (() => void) | null = null;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (ev) => {
      let msg: { id?: number; result?: unknown; error?: { message: string } };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.id === undefined) return;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    });
    const end = () => {
      if (this.closed) return;
      this.closed = true;
      for (const p of this.pending.values()) p.reject(new Error('browser connection closed'));
      this.pending.clear();
      this.onClose?.();
    };
    ws.addEventListener('close', end);
    ws.addEventListener('error', end);
  }

  static connect(url: string, timeoutMs: number): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('timed out connecting to the browser'));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new Socket(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('cannot connect to the browser debugging port'));
      });
    });
  }

  send<T = unknown>(method: string, params: object = {}, sessionId?: string, timeoutMs = 20_000): Promise<T> {
    if (this.closed) return Promise.reject(new Error('browser connection closed'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* already closed */
    }
  }
}

export class Page {
  constructor(
    private sock: Socket,
    readonly targetId: string,
    private sessionId: string,
  ) {}

  send<T = unknown>(method: string, params: object = {}, timeoutMs?: number) {
    return this.sock.send<T>(method, params, this.sessionId, timeoutMs);
  }

  async evaluate<T = unknown>(expression: string): Promise<T> {
    const r = await this.send<{ result: { value?: T }; exceptionDetails?: { text: string } }>('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value as T;
  }

  async navigate(url: string): Promise<void> {
    const r = await this.send<{ errorText?: string }>('Page.navigate', { url });
    if (r.errorText) throw new Error(r.errorText);
  }

  async setUserAgent(userAgent: string, acceptLanguage = 'en-US,en;q=0.9'): Promise<void> {
    await this.send('Emulation.setUserAgentOverride', { userAgent, acceptLanguage });
  }
}

/**
 * Command line for a debuggable browser. Keep this list short: Chromium shows a yellow "unsupported command-line
 * flag" banner for some switches, and Cloudflare treats browsers that hide automation (for example
 * `--disable-blink-features=AutomationControlled`) as hostile, so nothing here tries to disguise the browser.
 */
export function launchArgs(opts: LaunchOptions, profileDir: string, platform: NodeJS.Platform = process.platform): string[] {
  return [
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-default-apps',
    // credential-store switches only matter off Windows (Linux keyring / macOS keychain prompts)
    ...(platform === 'win32' ? [] : ['--password-store=basic', '--use-mock-keychain']),
    ...(opts.headless ? ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio'] : ['--window-size=1000,820']),
    ...(opts.extraArgs ?? []),
    opts.url ?? 'about:blank',
  ];
}

export class Browser {
  private pages = new Map<string, Page>();
  closedByUser = false;

  private constructor(
    private sock: Socket,
    private child: ChildProcess,
    readonly profileDir: string,
    readonly persistent = false,
  ) {
    live.add(this);
    sock.onClose = () => {
      this.closedByUser = true;
      live.delete(this);
    };
  }

  /** true once the browser window / process is gone */
  get gone() {
    return this.sock.closed || this.child.exitCode !== null;
  }

  static async launch(opts: LaunchOptions): Promise<Browser> {
    const persistent = !!opts.userDataDir;
    const profileDir = opts.userDataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'quotaglass-profile-'));
    if (persistent) {
      fs.mkdirSync(profileDir, { recursive: true });
      // a leftover port file from an earlier run would point at a browser that no longer exists
      fs.rmSync(path.join(profileDir, 'DevToolsActivePort'), { force: true });
    }
    const dropProfile = () => (persistent ? Promise.resolve() : rmProfile(profileDir));
    const args = launchArgs(opts, profileDir);
    const child = spawn(opts.exe, args, { stdio: 'ignore', windowsHide: !!opts.headless });
    let spawnError: Error | null = null;
    child.on('error', (e) => (spawnError = e));

    const portFile = path.join(profileDir, 'DevToolsActivePort');
    const deadline = Date.now() + (opts.startupTimeoutMs ?? 25_000);
    let endpoint: string | null = null;
    while (Date.now() < deadline) {
      if (spawnError) break;
      if (child.exitCode !== null) break;
      try {
        const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
        if (port && wsPath) {
          endpoint = `ws://127.0.0.1:${port}${wsPath}`;
          break;
        }
      } catch {
        /* not written yet */
      }
      await sleep(120);
    }
    if (!endpoint) {
      child.kill();
      await dropProfile();
      throw new Error(
        spawnError
          ? `cannot start the browser: ${(spawnError as Error).message}`
          : persistent
            ? 'the browser did not open its debugging port (is another window using the sign-in profile? close it and retry)'
            : 'the browser did not open its debugging port',
      );
    }
    try {
      const sock = await Socket.connect(endpoint, 8000);
      return new Browser(sock, child, profileDir, persistent);
    } catch (e) {
      child.kill();
      await dropProfile();
      throw e;
    }
  }

  async version(): Promise<{ product: string; userAgent: string }> {
    return this.sock.send('Browser.getVersion');
  }

  async targets(): Promise<TargetInfo[]> {
    const r = await this.sock.send<{ targetInfos: TargetInfo[] }>('Target.getTargets');
    return r.targetInfos.filter((t) => t.type === 'page');
  }

  async attach(targetId: string): Promise<Page> {
    const cached = this.pages.get(targetId);
    if (cached) return cached;
    const r = await this.sock.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(this.sock, targetId, r.sessionId);
    this.pages.set(targetId, page);
    return page;
  }

  /** The first page target (headless starts with one on about:blank). */
  async firstPage(): Promise<Page> {
    const t = (await this.targets())[0];
    if (t) return this.attach(t.targetId);
    const r = await this.sock.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    return this.attach(r.targetId);
  }

  async cookies(): Promise<CdpCookie[]> {
    const r = await this.sock.send<{ cookies: CdpCookie[] }>('Storage.getCookies');
    return r.cookies;
  }

  async setCookies(cookies: CdpCookieParam[]): Promise<void> {
    await this.sock.send('Storage.setCookies', { cookies });
  }

  async close(): Promise<void> {
    live.delete(this);
    if (!this.sock.closed) {
      await this.sock.send('Browser.close', {}, undefined, 3000).catch(() => undefined);
      this.sock.close();
    }
    const exited = await waitExit(this.child, 5000);
    if (!exited) this.child.kill();
    await waitExit(this.child, 3000);
    if (this.persistent) fs.rmSync(path.join(this.profileDir, 'DevToolsActivePort'), { force: true });
    else await rmProfile(this.profileDir);
  }
}

function waitExit(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

export async function rmProfile(dir: string) {
  for (let i = 0; i < 6; i++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await sleep(400);
    }
  }
}
