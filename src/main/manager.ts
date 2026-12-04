import { net, nativeTheme, app } from 'electron';
import os from 'node:os';
import fs from 'node:fs';
import { makeT, resolveLang } from '../shared/i18n';
import {
  PROVIDER_IDS,
  type AlertEvent,
  type AppState,
  type LoginMethod,
  type MockScenario,
  type ProviderData,
  type ProviderId,
  type ProviderSettings,
  type ProviderSnapshot,
  type SecretName,
  type Settings,
  type TestResult,
} from '../shared/types';
import { AlertService } from './alertService';
import { resolveMaterial, winBuild, type Material } from './platform';
import { providers } from './providers';
import { ProviderFailure } from './providers/types';
import { AlertTrackStore, History, SecretStore, loadSettings, saveSettings, secureBackend } from './store';
import { activeLoginOpen, finishActiveLogin, loginDeepSeek, loginGrok, createWebBridge } from './web';
import { findBrowser, type BrowserInfo } from './browser/locate';
import { loginProfileDir, loginWithBrowser, removeLoginProfile, type LoginHandle } from './browser/login';
import { probeDeepSeek, probeGrok } from './browser/session';
import { sites } from './sites';
import { inQuietHours, msUntilQuietEnd } from '../shared/schedule';
import { chromeUserAgent } from './ua';
import { detectSession } from '../shared/sessionImport';
import type { BrowserWindow } from 'electron';

const SECRET_NAMES: SecretName[] = ['deepseek.apiKey', 'deepseek.platformToken', 'grok.cookies', 'grok.userAgent'];

const netFetch: typeof fetch = (input, init) => net.fetch(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, init as RequestInit);

type Listener = () => void;

export class Manager {
  settings = loadSettings();
  secrets = new SecretStore();
  history = new History();
  snapshots = {} as Record<ProviderId, ProviderSnapshot>;
  refreshing = new Set<ProviderId>();
  alertLog: AlertEvent[] = [];
  alerts: AlertService;
  webLoginOpen: ProviderId | null = null;
  webLoginMethod: LoginMethod | null = null;
  private loginHandle: LoginHandle | null = null;
  private browserCache: { at: number; path: string; info: BrowserInfo | null } | null = null;
  private web = createWebBridge(
    () => this.browser()?.path ?? null,
    () => (process.env.QG_TEST_HOOKS === '1' && process.env.QG_BROWSER_ARGS ? process.env.QG_BROWSER_ARGS.split(' ').filter(Boolean) : []),
  );
  private listeners = new Set<Listener>();
  private timer: NodeJS.Timeout | null = null;
  private quietTimer: NodeJS.Timeout | undefined;
  private inflight = new Map<ProviderId, Promise<void>>();

  constructor(
    private demo: boolean,
    private hooks: { notify(title: string, body: string): boolean; supported(): boolean },
  ) {
    for (const id of PROVIDER_IDS) this.snapshots[id] = this.emptySnapshot(id);
    const store = new AlertTrackStore();
    this.alerts = new AlertService({
      settings: () => this.settings.alerts,
      now: () => Date.now(),
      load: () => store.load(),
      save: (t) => store.save(t),
      notify: (title, body) => hooks.notify(title, body),
      lang: () => this.lang(),
      t: () => makeT(this.lang()),
      onLog: (e) => {
        this.alertLog = [e, ...this.alertLog].slice(0, 8);
        this.emit();
      },
    });
  }

  lang() {
    return resolveLang(this.settings.language, app.getLocale());
  }

  material(): Material {
    return resolveMaterial(this.settings.material, process.platform, winBuild(process.platform, os.release()));
  }

  testNotification(): TestResult {
    return this.alerts.test();
  }

  private emptySnapshot(id: ProviderId): ProviderSnapshot {
    const ps = this.settings.providers[id];
    return {
      id,
      mock: ps.mock,
      status: this.isConfigured(id) || ps.mock ? 'ok' : 'unconfigured',
      fetchedAt: null,
      data: null,
    };
  }

  private isConfigured(id: ProviderId) {
    return providers[id].isConfigured({
      options: this.settings.providers[id].options,
      getSecret: (n) => this.secrets.get(n),
    });
  }

  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }

  getState(): AppState {
    const secrets = Object.fromEntries(SECRET_NAMES.map((n) => [n, this.secrets.has(n)])) as Record<SecretName, boolean>;
    return {
      settings: this.settings,
      snapshots: this.snapshots,
      refreshing: [...this.refreshing],
      secrets,
      platform: process.platform as AppState['platform'],
      isDark: nativeTheme.shouldUseDarkColors,
      nativeBlur: process.platform === 'darwin' || this.material() === 'acrylic',
      material: this.material(),
      alertLog: this.alertLog,
      notificationsSupported: this.hooks.supported(),
      secureBackend: secureBackend(),
      version: app.getVersion(),
      demo: this.demo,
      webLoginOpen: this.webLoginOpen,
      webLoginMethod: this.webLoginMethod,
      browser: (() => {
        const b = this.browser();
        return { found: !!b, name: b?.name ?? null, path: b?.path ?? null };
      })(),
    };
  }

  updateSettings(patch: Partial<Omit<Settings, 'providers'>>) {
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    if (patch.refreshMinutes !== undefined) this.schedule();
    if (patch.alerts) this.evaluateAll();
    this.emit();
  }

  updateProvider(id: ProviderId, patch: Partial<ProviderSettings>) {
    const prev = this.settings.providers[id];
    const next = { ...prev, ...patch, options: { ...prev.options, ...(patch.options ?? {}) } };
    this.settings = { ...this.settings, providers: { ...this.settings.providers, [id]: next } };
    saveSettings(this.settings);
    this.emit();
    if (next.enabled && (patch.mock !== undefined || patch.options || patch.enabled)) void this.refresh(id);
  }

  setSecret(name: SecretName, value: string | null) {
    this.secrets.set(name, value);
    this.emit();
    const id = name.split('.')[0] as ProviderId;
    void this.refresh(id);
  }

  /** The Chrome / Edge used for browser sign-in (settings override first); looked up at most every 20 s. */
  browser(): BrowserInfo | null {
    const override = this.settings.browserPath;
    const c = this.browserCache;
    if (c && c.path === override && Date.now() - c.at < 20_000) return c.info;
    const isFile = (p: string) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    };
    const hideAll = process.env.QG_TEST_HOOKS === '1' && process.env.QG_NO_BROWSER === '1';
    const info = hideAll ? null : findBrowser({ platform: process.platform, env: process.env, exists: isFile, override });
    this.browserCache = { at: Date.now(), path: override, info };
    return info;
  }

  /** message codes: ok | no-browser | cancelled | browser-closed | timeout | not-signed-in | busy | start-failed: <detail> */
  async webLogin(id: ProviderId, parent: BrowserWindow | null, method: LoginMethod = 'browser'): Promise<TestResult> {
    if (id !== 'deepseek' && id !== 'grok') return { ok: false, message: 'not a web provider' };
    if (activeLoginOpen() || this.loginHandle) return { ok: false, message: 'busy' };
    const site = sites();
    let secret: string | undefined;
    let userAgent: string | undefined;

    if (method === 'browser') {
      const br = this.browser();
      if (!br) return { ok: false, message: 'no-browser' };
      const extraArgs = process.env.QG_TEST_HOOKS === '1' && process.env.QG_BROWSER_ARGS ? process.env.QG_BROWSER_ARGS.split(' ').filter(Boolean) : [];
      const { handle, done } = loginWithBrowser({
        exe: br.path,
        url: id === 'deepseek' ? site.deepseek.signInUrl : site.grok.browserLoginUrl,
        extraArgs,
        userDataDir: loginProfileDir(app.getPath('userData'), id),
        probe: (b) => (id === 'deepseek' ? probeDeepSeek(b, site) : probeGrok(b, site)),
      });
      this.loginHandle = handle;
      this.webLoginOpen = id;
      this.webLoginMethod = 'browser';
      this.emit();
      try {
        const out = await done;
        if (!out.ok || !out.secret) return { ok: false, message: out.message };
        secret = out.secret;
        userAgent = out.userAgent;
      } finally {
        this.loginHandle = null;
        this.webLoginOpen = null;
        this.webLoginMethod = null;
        this.emit();
      }
    } else {
      this.webLoginOpen = id;
      this.webLoginMethod = 'embedded';
      this.emit();
      try {
        const out = await (id === 'deepseek' ? loginDeepSeek(parent) : loginGrok(parent));
        if (!out.ok || !out.secret) return { ok: false, message: out.message === 'Not signed in yet' ? 'not-signed-in' : out.message };
        secret = out.secret;
        userAgent = chromeUserAgent();
      } finally {
        this.webLoginOpen = null;
        this.webLoginMethod = null;
        this.emit();
      }
    }

    try {
      if (id === 'grok') this.secrets.set('grok.userAgent', userAgent ?? null);
      this.setSecret(id === 'deepseek' ? 'deepseek.platformToken' : 'grok.cookies', secret);
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
    return { ok: true, message: 'ok' };
  }

  /** "I have signed in": check right now instead of waiting for the next poll. */
  webFinishLogin() {
    if (this.loginHandle) this.loginHandle.poke();
    else finishActiveLogin();
  }

  webCancelLogin() {
    if (this.loginHandle) this.loginHandle.cancel();
    else finishActiveLogin();
  }

  /** Paste fallback: parse text copied from the browser (cookies / cURL / token) and store it encrypted. */
  importSession(id: ProviderId, text: string): TestResult {
    if (id !== 'deepseek' && id !== 'grok') return { ok: false, message: 'not a web provider' };
    const d = detectSession(id, String(text ?? '').slice(0, 200_000));
    if (!d.ok || !d.secret) return { ok: false, message: d.key };
    try {
      if (id === 'grok') this.secrets.set('grok.userAgent', d.userAgent ?? null);
      this.setSecret(id === 'deepseek' ? 'deepseek.platformToken' : 'grok.cookies', d.secret);
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
    return { ok: true, message: d.key };
  }

  webLogout(id: ProviderId) {
    if (id === 'deepseek' || id === 'grok') void removeLoginProfile(app.getPath('userData'), id);
    if (id === 'deepseek') this.setSecret('deepseek.platformToken', null);
    if (id === 'grok') {
      this.secrets.set('grok.userAgent', null);
      this.setSecret('grok.cookies', null);
    }
  }

  /** Re-checks the latest readings against the (possibly changed) alert rules. */
  evaluateAll() {
    for (const id of PROVIDER_IDS) {
      const snap = this.snapshots[id];
      if (this.settings.providers[id].enabled && snap.status === 'ok' && snap.data) this.alerts.evaluate(id, snap.data);
    }
  }

  start() {
    void this.refreshAll();
    this.schedule();
  }

  private schedule() {
    if (this.timer) clearInterval(this.timer);
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = undefined;
    const ms = Math.max(1, this.settings.refreshMinutes) * 60_000;
    this.timer = setInterval(() => this.autoRefresh(), ms);
    this.armQuietEnd();
  }

  /** Scheduled / system-triggered refresh: skipped during quiet hours. Manual refreshes call refreshAll directly. */
  autoRefresh() {
    if (inQuietHours()) {
      this.armQuietEnd();
      return Promise.resolve();
    }
    return this.refreshAll();
  }

  /** When quiet hours end, catch up once so the morning does not start with data up to a full interval old. */
  private armQuietEnd() {
    const wait = msUntilQuietEnd();
    if (wait <= 0 || this.quietTimer) return;
    this.quietTimer = setTimeout(() => {
      this.quietTimer = undefined;
      void this.refreshAll();
    }, wait + 1000);
  }

  stale(maxAgeMs: number) {
    return PROVIDER_IDS.some((id) => {
      const s = this.snapshots[id];
      return this.settings.providers[id].enabled && (!s.fetchedAt || Date.now() - s.fetchedAt > maxAgeMs);
    });
  }

  refreshAll() {
    return Promise.all(PROVIDER_IDS.filter((id) => this.settings.providers[id].enabled).map((id) => this.refresh(id))).then(() => undefined);
  }

  refresh(id: ProviderId): Promise<void> {
    const running = this.inflight.get(id);
    if (running) return running;
    const p = this.doRefresh(id).finally(() => {
      this.inflight.delete(id);
      this.refreshing.delete(id);
      this.emit();
    });
    this.inflight.set(id, p);
    this.refreshing.add(id);
    this.emit();
    return p;
  }

  private async doRefresh(id: ProviderId) {
    const ps = this.settings.providers[id];
    const prev = this.snapshots[id];
    const provider = providers[id];
    const mock = ps.mock;
    const scenario = (ps.options.mockScenario as MockScenario) || 'ok';
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 45_000);
    const ctx = {
      options: ps.options,
      getSecret: (n: string) => this.secrets.get(n),
      setSecret: (n: string, v: string | null) => this.secrets.set(n, v),
      history: this.history,
      signal: ctrl.signal,
      fetch: netFetch,
      web: this.web,
      now: () => Date.now(),
    };
    const base = { id, mock, fetchedAt: prev.fetchedAt };
    try {
      let data: ProviderData;
      if (mock) {
        await new Promise((r) => setTimeout(r, 650));
        if (scenario === 'unconfigured') {
          this.snapshots[id] = { ...base, status: 'unconfigured', data: null };
          return;
        }
        if (scenario === 'offline') throw new ProviderFailure('network', 'mock: offline');
        if (scenario === 'error') throw new ProviderFailure('auth', 'mock: HTTP 401');
        data = await provider.mock(ctx, scenario);
      } else {
        if (!provider.isConfigured(ctx)) {
          this.snapshots[id] = { ...base, status: 'unconfigured', data: null, fetchedAt: null };
          return;
        }
        if (!net.isOnline()) throw new ProviderFailure('network', 'offline');
        data = await provider.fetch(ctx);
      }
      this.snapshots[id] = { id, mock, status: 'ok', fetchedAt: Date.now(), data };
      if (ps.enabled) this.alerts.evaluate(id, data);
    } catch (e) {
      const f = e instanceof ProviderFailure ? e : new ProviderFailure('unknown', (e as Error).message);
      const keep = prev.data && prev.mock === mock ? prev.data : null;
      this.snapshots[id] = {
        id,
        mock,
        status: f.code === 'network' ? 'offline' : f.code === 'config' && !keep ? 'unconfigured' : 'error',
        fetchedAt: prev.fetchedAt,
        data: keep,
        stale: !!keep,
        error: { code: f.code, message: f.message },
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
