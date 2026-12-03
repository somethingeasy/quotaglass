import type { Browser, CdpCookie, CdpCookieParam, Page } from './cdp';
import { Browser as BrowserImpl } from './cdp';
import { DEEPSEEK_TOKEN_JS, type Sites } from '../sites';
import { scrapeGrokDashboard, serializeCookies, type PageDriver } from '../grokScrape';
import { ProviderFailure, type GrokPage } from '../providers/types';
import type { StoredCookie } from '../../shared/sessionImport';

/** Everything that turns a live browser (over CDP) into session data, or session data back into a browser. */

const SAME_SITE: Record<string, StoredCookie['sameSite']> = { Strict: 'strict', Lax: 'lax', None: 'no_restriction' };

export function fromCdpCookie(c: CdpCookie): StoredCookie {
  return {
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path,
    secure: c.secure,
    httpOnly: c.httpOnly,
    expirationDate: c.expires > 0 ? c.expires : undefined,
    sameSite: c.sameSite ? SAME_SITE[c.sameSite] : undefined,
  };
}

export function toCdpCookie(c: StoredCookie): CdpCookieParam {
  const secure = c.secure ?? true;
  const out: CdpCookieParam = {
    name: c.name,
    value: c.value,
    path: c.path ?? '/',
    secure,
    httpOnly: c.httpOnly,
    expires: c.expirationDate,
  };
  if (c.domain) out.domain = c.domain;
  else out.url = 'https://grok.com/';
  // SameSite=None is only accepted together with Secure
  if (c.sameSite === 'lax') out.sameSite = 'Lax';
  else if (c.sameSite === 'strict') out.sameSite = 'Strict';
  else if (c.sameSite === 'no_restriction' && secure) out.sameSite = 'None';
  return out;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

export async function grokJar(b: Browser, sites: Sites): Promise<StoredCookie[]> {
  return (await b.cookies()).filter((c) => sites.grok.host.test(c.domain.replace(/^\./, ''))).map(fromCdpCookie);
}

export interface Probed {
  secret: string;
}

/** DeepSeek: token from localStorage of any open platform.deepseek.com tab. */
export async function probeDeepSeek(b: Browser, sites: Sites): Promise<Probed | null> {
  for (const t of await b.targets()) {
    if (!sites.deepseek.host.test(hostOf(t.url))) continue;
    const page = await b.attach(t.targetId);
    const token = await page.evaluate<string | null>(DEEPSEEK_TOKEN_JS).catch(() => null);
    if (token) return { secret: token };
  }
  return null;
}

/** Grok: a signed-in cookie jar (needs the `sso` cookie) once a Grok tab has left the sign-in page. */
export async function probeGrok(b: Browser, sites: Sites): Promise<Probed | null> {
  const targets = await b.targets();
  const onGrok = targets.some((t) => sites.grok.host.test(hostOf(t.url)) && !/sign-?in|log-?in|\/auth\b/i.test(new URL(t.url).pathname));
  if (!onGrok) return null;
  const jar = await grokJar(b, sites);
  return jar.some((c) => c.name === 'sso') ? { secret: serializeCookies(jar) } : null;
}

function cdpDriver(b: Browser, page: Page, sites: Sites): PageDriver {
  return {
    open: (url) => page.navigate(url),
    url: () => page.evaluate<string>('location.href'),
    text: () => page.evaluate<string>('document.body ? document.body.innerText : ""'),
    fetchJson: (path) =>
      page.evaluate(`fetch(${JSON.stringify(path)}, { credentials: 'include', headers: { accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null)`),
    cookies: () => grokJar(b, sites),
  };
}

export interface HeadlessOptions {
  exe: string;
  sites: Sites;
  extraArgs?: string[];
}

/** One background visit to the dashboard in a headless copy of the user's own Chrome / Edge, with the saved cookies injected. */
export async function grokDashboardViaBrowser(cookiesJson: string, userAgent: string | null, signal: AbortSignal, o: HeadlessOptions): Promise<GrokPage> {
  let cookies: StoredCookie[];
  try {
    cookies = JSON.parse(cookiesJson) as StoredCookie[];
  } catch {
    throw new ProviderFailure('auth', 'Grok: stored session is unreadable');
  }
  const b = await BrowserImpl.launch({ exe: o.exe, headless: true, extraArgs: o.extraArgs });
  const abort = () => void b.close();
  signal.addEventListener('abort', abort);
  try {
    const page = await b.firstPage();
    const ua = userAgent ?? (await b.version()).userAgent.replace('HeadlessChrome', 'Chrome');
    await page.setUserAgent(ua);
    await b.setCookies(cookies.map(toCdpCookie));
    return await scrapeGrokDashboard(cdpDriver(b, page, o.sites), { dashboardUrl: o.sites.grok.dashboardUrl });
  } finally {
    signal.removeEventListener('abort', abort);
    await b.close().catch(() => undefined);
  }
}
