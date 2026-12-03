import type { ErrorCode, ProviderData, ProviderId, MockScenario } from '../../shared/types';

/** What the main process can do inside a signed-in web session. Kept abstract so providers stay testable without Electron. */
export interface GrokPage {
  /** final URL after redirects */
  url: string;
  /** document.body.innerText of the dashboard once it rendered (or of whatever was shown) */
  text: string;
  /** the page was a sign-in / challenge page instead of the dashboard */
  loggedOut: boolean;
  /** same-origin JSON fetched from inside the page; null if the call failed */
  subscriptions: unknown | null;
  credits: unknown | null;
  /** the cookie jar after the visit (servers rotate session cookies); null when unchanged/unavailable */
  cookies: string | null;
}

export interface WebBridge {
  /** `userAgent` is the browser the session was created in; Cloudflare ties cf_clearance to it */
  grokDashboard(cookiesJson: string, signal: AbortSignal, userAgent: string | null): Promise<GrokPage>;
}

export interface ProviderContext {
  options: Record<string, string>;
  getSecret(name: string): string | null;
  setSecret(name: string, value: string | null): void;
  history: HistoryStore;
  signal: AbortSignal;
  /** Chromium network stack in the app (browser-grade TLS), global fetch in tests */
  fetch: typeof fetch;
  web: WebBridge;
  now(): number;
}

export interface HistoryPoint {
  t: number;
  v: number;
}

export interface HistoryStore {
  record(key: string, value: number): void;
  get(key: string): HistoryPoint[];
  seed(key: string, points: HistoryPoint[]): void;
}

export interface Provider {
  id: ProviderId;
  isConfigured(ctx: Pick<ProviderContext, 'options' | 'getSecret'>): boolean;
  fetch(ctx: ProviderContext): Promise<ProviderData>;
  /** Fully offline demo data so the UI can be shown without any credentials. */
  mock(ctx: ProviderContext, scenario: MockScenario): Promise<ProviderData>;
}

export class ProviderFailure extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}
