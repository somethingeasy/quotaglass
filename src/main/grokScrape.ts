import { ProviderFailure, type GrokPage } from './providers/types';
import type { StoredCookie } from '../shared/sessionImport';

/** One visit to the Grok dashboard, independent of how the page is driven (Electron window or real browser over CDP). */
export interface PageDriver {
  /** starts loading `url`; resolves once navigation has begun */
  open(url: string): Promise<void>;
  url(): Promise<string>;
  /** document.body.innerText */
  text(): Promise<string>;
  /** same-origin JSON via fetch() inside the page, null on any failure */
  fetchJson(path: string): Promise<unknown | null>;
  /** the Grok cookies currently in the session */
  cookies(): Promise<StoredCookie[]>;
}

export const SIGNED_OUT_URL = /sign-?in|log-?in|accounts\.x\.ai|\/auth\b/i;
export const CHALLENGE_TEXT = /just a moment|verify(ing)? you are human|checking your browser/i;

export const serializeCookies = (cs: StoredCookie[]) =>
  JSON.stringify(
    cs.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      secure: c.secure,
      httpOnly: c.httpOnly,
      expirationDate: c.expirationDate,
      sameSite: c.sameSite,
    })),
  );

export interface ScrapeOptions {
  dashboardUrl: string;
  sleep?: (ms: number) => Promise<void>;
  loadTimeoutMs?: number;
  renderTimeoutMs?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function scrapeGrokDashboard(d: PageDriver, o: ScrapeOptions): Promise<GrokPage> {
  const sleep = o.sleep ?? defaultSleep;
  const loadMs = o.loadTimeoutMs ?? 25_000;
  await Promise.race([
    d.open(o.dashboardUrl),
    sleep(loadMs).then(() => {
      throw new ProviderFailure('network', `Grok: dashboard did not load in ${Math.round(loadMs / 1000)} s`);
    }),
  ]).catch((e) => {
    if (e instanceof ProviderFailure) throw e;
    if ((e as { code?: string }).code === 'ERR_ABORTED') return;
    throw new ProviderFailure('network', `Grok: ${(e as Error).message}`);
  });

  let text = '';
  let loggedOut = false;
  let url = '';
  const deadline = Date.now() + (o.renderTimeoutMs ?? 22_000);
  while (Date.now() < deadline) {
    url = await d.url().catch(() => url);
    let where = '';
    try {
      const u = new URL(url || 'about:blank');
      where = u.host + u.pathname;
    } catch {
      /* keep empty */
    }
    if (SIGNED_OUT_URL.test(where)) {
      loggedOut = true;
      break;
    }
    text = await d.text().catch(() => '');
    if (/weekly\s+included\s+usage/i.test(text)) break;
    if (CHALLENGE_TEXT.test(text.slice(0, 400))) {
      throw new ProviderFailure('auth', 'Grok: Cloudflare challenge; sign in again with the browser from the settings page');
    }
    await sleep(800);
  }
  const [subscriptions, credits] = loggedOut ? [null, null] : await Promise.all([d.fetchJson('/rest/subscriptions').catch(() => null), d.fetchJson('/rest/grok/credits').catch(() => null)]);
  const jar = loggedOut ? [] : await d.cookies().catch(() => [] as StoredCookie[]);
  return {
    url,
    text,
    loggedOut,
    subscriptions,
    credits,
    cookies: jar.some((c) => c.name === 'sso') ? serializeCookies(jar) : null,
  };
}
