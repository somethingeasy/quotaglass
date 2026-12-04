/**
 * Parsers for the "paste it from your browser" fallback. They accept whatever a person can realistically
 * copy out of DevTools and pull the session material out of it. Pure functions: the renderer uses them for
 * live feedback, the main process re-runs them before anything is stored.
 */

export interface StoredCookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  expirationDate?: number;
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
}

export interface ImportDetection {
  ok: boolean;
  /** i18n key explaining what was (not) found */
  key: 'import.ok.token' | 'import.ok.cookies' | 'import.err.empty' | 'import.err.noToken' | 'import.err.noSso' | 'import.err.format';
  /** number of cookies / token length, for the message */
  count?: number;
  /** last characters of the token, never the whole secret */
  tail?: string;
  /** value to store as the provider secret */
  secret?: string;
  /** user agent found in a pasted request (cf_clearance is tied to it) */
  userAgent?: string;
  hasClearance?: boolean;
}

const unquote = (s: string) => s.trim().replace(/^["'`]+|["'`]+$/g, '');

/** Chrome's "Copy as cURL (cmd)" escapes with ^ ; undo it so the same regexes work for every variant. */
function normalizeCurl(text: string): string {
  let t = text.replace(/\r\n?/g, '\n');
  if (/\^"/.test(t)) t = t.replace(/\^\n/g, ' ').replace(/\^(.)/g, '$1');
  return t.replace(/\\\n/g, ' ');
}

function headerFromCurl(text: string, name: string): string | undefined {
  const re = new RegExp(`(?:-H|--header)\\s+(["'])${name}\\s*:\\s*([\\s\\S]*?)\\1`, 'i');
  return re.exec(text)?.[2]?.trim();
}

function cookieFromCurl(text: string): string | undefined {
  const fromHeader = headerFromCurl(text, 'cookie');
  if (fromHeader) return fromHeader;
  const m = /(?:^|\s)(?:-b|--cookie)\s+(["'])([\s\S]*?)\1/.exec(text);
  return m?.[2]?.trim();
}

function parseCookieHeader(header: string): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  for (const part of header.split(/;\s*|\n+/)) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) continue;
    out.push({ name, value: part.slice(i + 1).trim() });
  }
  return out;
}

function fromJsonArray(text: string): StoredCookie[] | null {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(j) ? j : j && typeof j === 'object' && Array.isArray((j as { cookies?: unknown }).cookies) ? (j as { cookies: unknown[] }).cookies : null;
  if (!list) return null;
  const out: StoredCookie[] = [];
  for (const c of list as Record<string, unknown>[]) {
    if (!c || typeof c.name !== 'string' || typeof c.value !== 'string') continue;
    const exp = typeof c.expirationDate === 'number' ? c.expirationDate : typeof c.expires === 'number' && c.expires > 0 ? c.expires : undefined;
    const ss = String(c.sameSite ?? '').toLowerCase();
    out.push({
      name: c.name,
      value: c.value,
      domain: typeof c.domain === 'string' ? c.domain : '.grok.com',
      path: typeof c.path === 'string' ? c.path : '/',
      secure: typeof c.secure === 'boolean' ? c.secure : true,
      httpOnly: typeof c.httpOnly === 'boolean' ? c.httpOnly : undefined,
      expirationDate: exp,
      sameSite: ss === 'lax' ? 'lax' : ss === 'strict' ? 'strict' : ss === 'none' || ss === 'no_restriction' ? 'no_restriction' : undefined,
    });
  }
  return out;
}

const JWT_RE = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function detectGrok(text: string): ImportDetection {
  const raw = text.trim();
  if (!raw) return { ok: false, key: 'import.err.empty' };
  let cookies = fromJsonArray(raw);
  let userAgent: string | undefined;
  if (!cookies) {
    const t = normalizeCurl(raw);
    userAgent = headerFromCurl(t, 'user-agent');
    let header = /^\s*curl\b/i.test(t) ? cookieFromCurl(t) : undefined;
    if (!header) {
      const line = /^\s*(?:-H\s+["']?)?cookie\s*:\s*(.+)$/im.exec(t);
      header = line ? unquote(line[1]) : undefined;
    }
    if (!header && !/^\s*curl\b/i.test(t)) {
      const bare = unquote(t.trim());
      // the sso cookie is a JWT; a lone one pasted from DevTools → Application → Cookies is taken as that cookie
      header = JWT_RE.test(bare) ? `sso=${bare}` : unquote(t.split('\n').map((l) => l.trim()).filter(Boolean).join('; '));
    }
    if (!header) return { ok: false, key: 'import.err.format' };
    const pairs = parseCookieHeader(header);
    if (pairs.length === 0) return { ok: false, key: 'import.err.format' };
    cookies = pairs.map((p) => ({ name: p.name, value: p.value, domain: '.grok.com', path: '/', secure: true }));
  }
  if (cookies.length === 0) return { ok: false, key: 'import.err.format' };
  const hasClearance = cookies.some((c) => c.name === 'cf_clearance');
  if (!cookies.some((c) => c.name === 'sso')) return { ok: false, key: 'import.err.noSso', count: cookies.length, hasClearance };
  return { ok: true, key: 'import.ok.cookies', count: cookies.length, secret: JSON.stringify(cookies), userAgent, hasClearance };
}

const TOKEN_RE = /^[A-Za-z0-9._~+/=-]{20,}$/;

export function detectDeepSeek(text: string): ImportDetection {
  const raw = text.trim();
  if (!raw) return { ok: false, key: 'import.err.empty' };
  const t = normalizeCurl(raw);
  let token: string | undefined;

  const bearer = /authorization\s*:\s*bearer\s+([A-Za-z0-9._~+/=-]{20,})/i.exec(t) ?? /\bbearer\s+([A-Za-z0-9._~+/=-]{20,})/i.exec(t);
  if (bearer) token = bearer[1];

  if (!token) {
    try {
      const j = JSON.parse(raw) as unknown;
      const v = typeof j === 'string' ? j : j && typeof j === 'object' ? ((j as { value?: unknown; token?: unknown }).value ?? (j as { token?: unknown }).token) : undefined;
      if (typeof v === 'string' && TOKEN_RE.test(v)) token = v;
    } catch {
      /* not JSON */
    }
  }
  if (!token) {
    const bare = unquote(raw);
    if (TOKEN_RE.test(bare)) token = bare;
  }
  if (!token) return { ok: false, key: /\s/.test(raw) || raw.length < 20 ? 'import.err.format' : 'import.err.noToken' };
  return { ok: true, key: 'import.ok.token', count: token.length, tail: token.slice(-4), secret: token };
}

export function detectSession(id: 'deepseek' | 'grok', text: string): ImportDetection {
  return id === 'deepseek' ? detectDeepSeek(text) : detectGrok(text);
}
