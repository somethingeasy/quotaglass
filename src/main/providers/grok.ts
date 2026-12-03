import type { Metric, Note, ProviderData } from '../../shared/types';
import { arr, isObj, num } from './http';
import { ProviderFailure, type GrokPage, type Provider } from './types';

/**
 * Grok / The X Subscription: plan, status and the weekly included usage shared by Grok and Cursor.
 * xAI publishes no API for this, so the data comes from the signed-in dashboard at grok.com/dashboard
 * (docs.x.ai/x-subscription/manage: "Billing & invoices -> Current plan card").
 *
 * Strategy, in order of trust:
 *  1. DOM: read the rendered dashboard text and parse the plan card. This is what the reference screenshot
 *     shows, and it does not depend on any internal endpoint.
 *  2. Internal JSON, fetched from inside the signed-in page: GET /rest/subscriptions (tier/status/period end,
 *     schema seen in community fixtures) and GET /rest/grok/credits (weekly percent + per-product split,
 *     endpoint exists but its schema is only known from third-party notes). Used only to fill gaps.
 * Neither path has been run against a live account by this project; the DOM parser is covered by fixtures
 * that reproduce the reference screenshot's text.
 */

export interface ParsedGrok {
  plan?: string;
  status?: string;
  weeklyPercent?: number;
  resetsRaw?: string;
  resetsMs?: number;
  breakdown: { label: string; value: number }[];
  planEndRaw?: string;
  planEndMs?: number;
  planEndKind?: 'ends' | 'renews';
}

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?';
const STATUS = 'Active|Canceling|Cancelling|Canceled|Cancelled|Past due|Trialing|Paused|Expired|Inactive';
const STATUS_LINE = new RegExp(`^(?:(.*?)\\s+)?(${STATUS})$`, 'i');
const PLAN_NAME = /^(free|plus|premium|super|ultra|supergrok(?: heavy| pro)?|grok pro|x premium\+?)$/i;
const NOISE = /^(current plan|plan|billing|billing & invoices|renew plan|resume plan|upgrade|manage|change plan|view usage|usage|\.{2,}|…|⋯|more)$/i;

export function parseLooseDate(raw: string, now: number): number | undefined {
  const clean = raw.replace(/\./g, '').replace(/\s+/g, ' ').trim();
  const hasYear = /\d{4}/.test(clean);
  const year = new Date(now).getFullYear();
  let t = Date.parse(`${hasYear ? clean : `${clean}, ${year}`} 12:00:00`);
  if (!Number.isFinite(t)) return undefined;
  if (!hasYear && t < now - 2 * 86_400_000) t = Date.parse(`${clean}, ${year + 1} 12:00:00`);
  return Number.isFinite(t) ? t : undefined;
}

export function parseGrokDashboardText(text: string, now = Date.now()): ParsedGrok {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const flat = lines.join(' ');
  const out: ParsedGrok = { breakdown: [] };

  const weekly = /(\d+(?:\.\d+)?)\s*%\s*(?:of\s+)?(?:your\s+)?weekly\s+included\s+usage/i.exec(flat) ?? /weekly\s+included\s+usage\D{0,16}(\d+(?:\.\d+)?)\s*%/i.exec(flat);
  if (weekly) out.weeklyPercent = parseFloat(weekly[1]);

  const resets = new RegExp(`Resets?\\s+(?:on\\s+)?(${MONTH}\\s+\\d{1,2}(?:,\\s*\\d{4})?)`, 'i').exec(flat);
  if (resets) {
    out.resetsRaw = resets[1];
    out.resetsMs = parseLooseDate(resets[1], now);
  }
  const end = new RegExp(`Plan\\s+(ends?|renews?|ending|renewing)\\s+(?:on\\s+)?(${MONTH}\\s+\\d{1,2},?\\s*\\d{4})`, 'i').exec(flat);
  if (end) {
    out.planEndKind = /^end/i.test(end[1]) ? 'ends' : 'renews';
    out.planEndRaw = end[2];
    out.planEndMs = parseLooseDate(end[2], now);
  }

  if (weekly) {
    let seg = flat.slice((weekly.index ?? 0) + weekly[0].length);
    if (end && end.index !== undefined) {
      const cut = seg.search(/Plan\s+(?:ends?|renews?|ending|renewing)/i);
      if (cut >= 0) seg = seg.slice(0, cut);
    }
    seg = seg.replace(new RegExp(`Resets?\\s+(?:on\\s+)?${MONTH}\\s+\\d{1,2}(?:,\\s*\\d{4})?`, 'i'), ' ');
    const re = /([A-Z][A-Za-z0-9]*(?: [A-Za-z0-9]+){0,2})\s+(\d{1,3}(?:\.\d+)?)\s*%/g;
    for (let m = re.exec(seg); m; m = re.exec(seg)) {
      if (!out.breakdown.some((b) => b.label === m![1])) out.breakdown.push({ label: m[1], value: parseFloat(m[2]) });
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const m = STATUS_LINE.exec(lines[i]);
    if (!m) continue;
    out.status = m[2];
    const inline = m[1]?.trim();
    const prev = lines[i - 1];
    if (inline && !NOISE.test(inline)) out.plan = inline;
    else if (prev && prev.length <= 32 && !NOISE.test(prev) && !STATUS_LINE.test(prev)) out.plan = prev;
    break;
  }
  if (!out.plan) out.plan = lines.find((l) => PLAN_NAME.test(l));
  return out;
}

const pretty = (s: string) =>
  s
    .replace(/^(SUBSCRIPTION_TIER_|SUBSCRIPTION_STATUS_|PRODUCT_|USAGE_PERIOD_TYPE_)/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/^Api$/, 'API');

export function parseSubscriptions(json: unknown): { tier?: string; status?: string; endMs?: number } | null {
  const list = (isObj(json) ? arr(json.subscriptions) : arr(json)).filter(isObj);
  if (!list.length) return null;
  const active = list.find((s) => /ACTIVE/.test(String(s.status)) && !/INACTIVE/.test(String(s.status))) ?? list[0];
  const stripe = isObj(active.stripe) ? active.stripe : {};
  const end = Date.parse(String(active.billingPeriodEnd ?? stripe.currentPeriodEnd ?? ''));
  return {
    tier: active.tier ? pretty(String(active.tier)) : undefined,
    status: active.status ? pretty(String(active.status)) : undefined,
    endMs: Number.isFinite(end) ? end : undefined,
  };
}

function findKey(v: unknown, key: string, depth = 0): unknown {
  if (depth > 5 || !isObj(v)) return undefined;
  if (key in v) return v[key];
  for (const child of Object.values(v)) {
    const r = findKey(child, key, depth + 1);
    if (r !== undefined) return r;
  }
  return undefined;
}

export function parseCredits(json: unknown): { percent?: number; breakdown: { label: string; value: number }[]; endMs?: number } | null {
  const pct = findKey(json, 'creditUsagePercent') ?? findKey(json, 'usagePercent');
  const products = arr(findKey(json, 'productUsage'));
  const period = findKey(json, 'currentPeriod');
  const end = isObj(period) ? Date.parse(String(period.end ?? '')) : NaN;
  if (pct === undefined && !products.length) return null;
  return {
    percent: pct === undefined ? undefined : num(pct),
    breakdown: products
      .filter(isObj)
      .map((p) => ({ label: pretty(String(p.product ?? p.name ?? '')), value: num(p.usagePercent ?? p.usedPercent) }))
      .filter((p) => p.label),
    endMs: Number.isFinite(end) ? end : undefined,
  };
}

const STATUS_KEY: Record<string, { key: string; tone: 'ok' | 'warn' | 'bad' }> = {
  active: { key: 'grok.status.active', tone: 'ok' },
  canceling: { key: 'grok.status.canceling', tone: 'warn' },
  cancelling: { key: 'grok.status.canceling', tone: 'warn' },
  canceled: { key: 'grok.status.canceled', tone: 'bad' },
  cancelled: { key: 'grok.status.canceled', tone: 'bad' },
  'past due': { key: 'grok.status.pastDue', tone: 'bad' },
  trialing: { key: 'grok.status.trialing', tone: 'ok' },
  paused: { key: 'grok.status.paused', tone: 'warn' },
  expired: { key: 'grok.status.expired', tone: 'bad' },
  inactive: { key: 'grok.status.expired', tone: 'bad' },
};

export function buildGrokData(p: ParsedGrok, mock: boolean, extra?: { subs?: ReturnType<typeof parseSubscriptions>; credits?: ReturnType<typeof parseCredits> }): ProviderData {
  const merged: ParsedGrok = { ...p, breakdown: [...p.breakdown] };
  const { subs, credits } = extra ?? {};
  if (merged.weeklyPercent === undefined && credits?.percent !== undefined) merged.weeklyPercent = credits.percent;
  if (!merged.breakdown.length && credits?.breakdown.length) merged.breakdown = credits.breakdown;
  if (merged.resetsMs === undefined && credits?.endMs !== undefined) merged.resetsMs = credits.endMs;
  if (!merged.plan && subs?.tier) merged.plan = subs.tier;
  if (!merged.status && subs?.status) merged.status = subs.status;
  if (merged.planEndMs === undefined && subs?.endMs !== undefined) {
    merged.planEndMs = subs.endMs;
    merged.planEndKind ??= /cancel|inactive|expired/i.test(merged.status ?? '') ? 'ends' : 'renews';
  }
  if (!merged.plan && merged.weeklyPercent === undefined) {
    throw new ProviderFailure('parse', 'Grok: dashboard did not contain a plan card or weekly usage (page layout changed, or the page is not in English?)');
  }

  const st = merged.status ? STATUS_KEY[merged.status.toLowerCase()] : undefined;
  const metrics: Metric[] = [];
  if (merged.plan) {
    metrics.push({
      kind: 'value',
      id: 'plan',
      label: 'metric.grok.plan',
      raw: merged.plan,
      sub: merged.status ? (st ? { key: st.key } : { raw: merged.status }) : undefined,
      tone: st?.tone === 'bad' ? 'bad' : undefined,
    });
  }
  if (merged.weeklyPercent !== undefined) {
    metrics.push({
      kind: 'gauge',
      id: 'weekly',
      label: 'metric.grok.weekly',
      used: merged.weeklyPercent,
      total: 100,
      unit: 'percent',
      segments: merged.breakdown,
    });
  }
  const dateValue = (id: string, label: string, ms: number | undefined, raw: string | undefined): Metric | null =>
    ms !== undefined ? { kind: 'value', id, label, amount: ms, unit: 'date' } : raw ? { kind: 'value', id, label, raw } : null;
  const reset = dateValue('reset', 'metric.grok.reset', merged.resetsMs, merged.resetsRaw);
  if (reset) metrics.push(reset);
  const end = dateValue('planEnd', merged.planEndKind === 'renews' ? 'metric.grok.renews' : 'metric.grok.planEnd', merged.planEndMs, merged.planEndRaw);
  if (end) metrics.push(end);

  const notes: Note[] = [{ key: 'note.grok.source' }, { key: 'note.grok.pool' }];
  if (!mock) notes.push({ key: 'note.unverified.web' });
  if (mock) notes.push({ key: 'note.mock' });
  return {
    metrics,
    badge: merged.status && !/^(active|trialing)$/i.test(merged.status) ? { text: merged.status, raw: true, tone: st?.tone ?? 'warn' } : undefined,
    notes,
    source: 'web',
    unverified: !mock,
  };
}

export const MOCK_GROK_TEXT = `Current plan
Premium
Canceling
...
Renew plan
10%
of weekly included usage
Resets Dec 3
Grok Bot 9%
Cursor 1%
Plan ends Jan 30, 2027`;

export function pageToData(page: GrokPage, now: number): ProviderData {
  if (page.loggedOut) throw new ProviderFailure('auth', 'Grok: signed out (redirected to sign-in)');
  const parsed = parseGrokDashboardText(page.text, now);
  return buildGrokData(parsed, false, { subs: parseSubscriptions(page.subscriptions), credits: parseCredits(page.credits) });
}

export const grok: Provider = {
  id: 'grok',
  isConfigured: (ctx) => !!ctx.getSecret('grok.cookies'),

  async fetch(ctx) {
    const cookies = ctx.getSecret('grok.cookies');
    if (!cookies) throw new ProviderFailure('config', 'Grok: not signed in');
    let page: GrokPage;
    try {
      page = await ctx.web.grokDashboard(cookies, ctx.signal, ctx.getSecret('grok.userAgent'));
    } catch (e) {
      if (e instanceof ProviderFailure) throw e;
      throw new ProviderFailure('network', `Grok: ${(e as Error).message}`);
    }
    if (page.cookies && page.cookies !== cookies) ctx.setSecret('grok.cookies', page.cookies);
    return pageToData(page, ctx.now());
  },

  async mock(ctx, scenario) {
    const text = scenario === 'low' ? MOCK_GROK_TEXT.replace('10%\nof weekly', '86%\nof weekly').replace('Grok Bot 9%', 'Grok Bot 79%').replace('Cursor 1%', 'Cursor 7%') : MOCK_GROK_TEXT;
    return buildGrokData(parseGrokDashboardText(text, ctx.now()), true);
  },
};
