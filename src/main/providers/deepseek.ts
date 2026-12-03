import type { Metric, Note, ProviderData, Series, Unit, ValueMetric } from '../../shared/types';
import { chromeUserAgent } from '../ua';
import { DAY, arr, dayStart, httpJson, isObj, num } from './http';
import { ProviderFailure, type HistoryPoint, type Provider, type ProviderContext } from './types';

/**
 * Two data paths:
 *
 * 1. Web session (primary). platform.deepseek.com is a single-page app that calls a private JSON API under
 *    /api/v0 with `Authorization: Bearer <localStorage.userToken.value>`. The user signs in once in an in-app
 *    window; only that token is kept (encrypted). Endpoints and field names follow community clients that
 *    work against real accounts, and the endpoints were probed on 2026-12 (they exist and answer
 *    code 40002 "Missing Token" / 40003 "invalid token" without credentials). The response parsing below has
 *    NOT been run against a live account by this project.
 * 2. Official API key: GET https://api.deepseek.com/user/balance. Balance only.
 */

const PLATFORM = 'https://platform.deepseek.com/api/v0';
const OFFICIAL = 'https://api.deepseek.com/user/balance';
const TZ = 8 * 3600;

export const gmt8DayStart = (ms: number): number => Math.floor((Math.floor(ms / 1000) + TZ) / 86400) * 86400 - TZ;

const asUnit = (c: string): Unit => (c === 'USD' ? 'USD' : 'CNY');

export function compactInt(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function pickWallet(list: unknown[], currency?: string) {
  const w = list.filter(isObj);
  return w.find((x) => x.currency === currency) ?? w[0];
}

export interface Summary {
  currency: string;
  topup: number;
  granted: number;
  totalCost: number | null;
}

/** data.biz_data of GET /users/get_user_summary */
export function parseSummary(biz: unknown): Summary {
  if (!isObj(biz) || (!Array.isArray(biz.normal_wallets) && !Array.isArray(biz.bonus_wallets))) {
    throw new ProviderFailure('parse', 'DeepSeek: get_user_summary has no wallets (API shape changed?)');
  }
  const normal = pickWallet(arr(biz.normal_wallets));
  const currency = String(normal?.currency ?? pickWallet(arr(biz.bonus_wallets))?.currency ?? 'CNY');
  const bonus = arr(biz.bonus_wallets).filter(isObj).filter((w) => !w.currency || w.currency === currency);
  const cost = pickWallet(arr(biz.total_costs), currency);
  return {
    currency,
    topup: num(pickWallet(arr(biz.normal_wallets), currency)?.balance),
    granted: bonus.reduce((a, w) => a + num(w.balance), 0),
    totalCost: cost ? num(cost.amount) : null,
  };
}

const bucketDay = (t: unknown) => {
  let n = num(t);
  if (n > 1e12) n /= 1000;
  return gmt8DayStart(n * 1000);
};

/** data.biz_data of GET /usage/by_api_key/cost: { data: [{ currency, series: [{ buckets: [{ time, cost }] }] }] } */
export function parseCostByDay(biz: unknown, currency: string): Map<number, number> {
  const out = new Map<number, number>();
  if (!isObj(biz)) return out;
  const groups = arr(biz.data).filter(isObj);
  const group = groups.find((g) => g.currency === currency) ?? groups[0];
  const series = group ? arr(group.series) : arr(biz.series);
  for (const s of series.filter(isObj)) {
    for (const b of arr(s.buckets).filter(isObj)) {
      const day = bucketDay(b.time);
      out.set(day, (out.get(day) ?? 0) + num(b.cost));
    }
  }
  return out;
}

export interface DayUsage {
  requests: number;
  hit: number;
  miss: number;
  response: number;
}

/** data.biz_data of GET /usage/by_api_key/amount: { series: [{ buckets: [{ time, usage: { REQUEST, ... } }] }] } */
export function parseUsageByDay(biz: unknown): Map<number, DayUsage> {
  const out = new Map<number, DayUsage>();
  if (!isObj(biz)) return out;
  const direct = arr(biz.series);
  const series = direct.length ? direct : arr(biz.data).flatMap((g) => (isObj(g) ? arr(g.series) : []));
  for (const s of series.filter(isObj)) {
    for (const b of arr(s.buckets).filter(isObj)) {
      const u = isObj(b.usage) ? b.usage : {};
      const day = bucketDay(b.time);
      const d = out.get(day) ?? { requests: 0, hit: 0, miss: 0, response: 0 };
      d.requests += num(u.REQUEST);
      d.hit += num(u.PROMPT_CACHE_HIT_TOKEN);
      d.miss += num(u.PROMPT_CACHE_MISS_TOKEN);
      d.response += num(u.RESPONSE_TOKEN);
      out.set(day, d);
    }
  }
  return out;
}

export interface WebSnapshot {
  summary: Summary;
  /** undefined when the usage endpoints failed but the balance worked */
  usage?: { cost: Map<number, number>; amount: Map<number, DayUsage>; today: number };
}

function value(id: string, label: string, v: Partial<ValueMetric>): ValueMetric {
  return { kind: 'value', id, label, ...v };
}

export function buildWebData(w: WebSnapshot, mock: boolean): ProviderData {
  const { summary } = w;
  const unit = asUnit(summary.currency);
  const metrics: Metric[] = [
    value('topup', 'metric.deepseek.topup', { amount: summary.topup, unit }),
    ...(summary.totalCost !== null ? [value('cost_total', 'metric.deepseek.costTotal', { amount: summary.totalCost, unit })] : []),
  ];
  const notes: Note[] = [{ key: 'note.deepseek.web' }, { key: 'note.deepseek.delay' }, { key: 'note.unverified.web' }];

  if (w.usage) {
    const { cost, amount, today } = w.usage;
    const u = amount.get(today) ?? { requests: 0, hit: 0, miss: 0, response: 0 };
    const input = u.hit + u.miss;
    metrics.push(
      value('cost_today', 'metric.deepseek.costToday', { amount: cost.get(today) ?? 0, unit }),
      value('requests_today', 'metric.deepseek.requestsToday', { amount: u.requests, unit: 'count' }),
      value('tokens_today', 'metric.deepseek.tokensToday', {
        amount: input + u.response,
        unit: 'count',
        sub: { key: 'sub.tokensSplit', params: { input: compactInt(input), output: compactInt(u.response) } },
      }),
      input > 0
        ? value('cache_hit', 'metric.deepseek.cacheHit', {
            amount: (u.hit / input) * 100,
            unit: 'percent',
            sub: { key: 'sub.cacheSplit', params: { hit: compactInt(u.hit), total: compactInt(input) } },
          })
        : value('cache_hit', 'metric.deepseek.cacheHit', { text: 'common.noData' }),
    );
    const points = Array.from({ length: 7 }, (_, i) => {
      const day = today - (6 - i) * 86400;
      return { t: day * 1000 + 12 * 3_600_000, v: Math.round((cost.get(day) ?? 0) * 100) / 100 };
    });
    const series: Series = { label: 'series.deepseek.official', unit, points };
    metrics.push({ kind: 'chart', id: 'trend', label: 'metric.deepseek.trend', series });
  } else {
    notes.push({ key: 'note.deepseek.noUsage', tone: 'warn' });
  }
  metrics.push(
    value('granted', 'metric.deepseek.granted', { amount: summary.granted, unit }),
    value('balance_total', 'metric.deepseek.balanceTotal', { amount: summary.topup + summary.granted, unit }),
  );
  if (mock) notes.push({ key: 'note.mock' });
  return { metrics, notes, source: 'web', unverified: !mock };
}

interface BalanceResponse {
  is_available?: boolean;
  balance_infos?: { currency: 'CNY' | 'USD'; total_balance: string; granted_balance: string; topped_up_balance: string }[];
}

/** Local spend estimate from balance deltas; only used on the API-key path, always labelled as an estimate. */
export function deriveDailySpend(points: HistoryPoint[], days: number, now = Date.now()) {
  const today = dayStart(now);
  const buckets = new Map<number, number>();
  for (let i = days - 1; i >= 0; i--) buckets.set(today - i * DAY, 0);
  for (let i = 1; i < points.length; i++) {
    const delta = points[i - 1].v - points[i].v;
    if (delta <= 0) continue;
    const day = dayStart(points[i].t);
    if (buckets.has(day)) buckets.set(day, (buckets.get(day) ?? 0) + delta);
  }
  const series = [...buckets.entries()].map(([t, v]) => ({ t, v: Math.round(v * 100) / 100 }));
  const covered = points.length >= 2 ? Math.max(1, Math.ceil((now - dayStart(points[0].t)) / DAY)) : 0;
  return { series, covered };
}

export function buildApiData(res: BalanceResponse, history: HistoryPoint[], hint: ProviderData['hint'], now = Date.now()): ProviderData {
  const infos = res.balance_infos ?? [];
  if (infos.length === 0) throw new ProviderFailure('server', 'DeepSeek: empty balance_infos');
  const primary = infos.find((i) => i.currency === 'CNY') ?? infos[0];
  const unit = asUnit(primary.currency);
  const metrics: Metric[] = [
    value('topup', 'metric.deepseek.topup', { amount: parseFloat(primary.topped_up_balance), unit }),
    value('granted', 'metric.deepseek.granted', { amount: parseFloat(primary.granted_balance), unit }),
    value('balance_total', 'metric.deepseek.balanceTotal', { amount: parseFloat(primary.total_balance), unit }),
  ];
  const { series, covered } = deriveDailySpend(history, 7, now);
  if (covered >= 1 && history.length >= 2) {
    metrics.push(value('cost_today', 'metric.deepseek.costToday', { amount: series[series.length - 1]?.v ?? 0, unit, sub: { key: 'sub.estimated' } }));
    metrics.push({ kind: 'chart', id: 'trend', label: 'metric.deepseek.trend', series: { label: 'series.deepseek.derived', unit, points: series, derived: true } });
  }
  return {
    metrics,
    badge: res.is_available === false ? { text: 'row.available.no', tone: 'bad' } : undefined,
    notes: [{ key: 'note.deepseek.apiOnly' }],
    hint,
    source: 'api',
  };
}

const platformHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/json',
  'x-client-platform': 'web',
  Referer: 'https://platform.deepseek.com/usage',
  'User-Agent': chromeUserAgent(),
});

/** Platform envelope: HTTP 200 with { code, msg, data: { biz_code, biz_msg, biz_data } }. */
async function platformGet(ctx: ProviderContext, token: string, path: string): Promise<unknown> {
  const body = await httpJson<unknown>(`${PLATFORM}${path}`, { headers: platformHeaders(token), signal: ctx.signal }, 'DeepSeek console', ctx.fetch);
  if (!isObj(body)) throw new ProviderFailure('parse', 'DeepSeek console: unexpected response');
  const code = num(body.code);
  if (code === 40002 || code === 40003 || code === 40001) throw new ProviderFailure('auth', `DeepSeek console: ${String(body.msg ?? code)}`);
  if (code !== 0) throw new ProviderFailure('server', `DeepSeek console: code ${code} ${String(body.msg ?? '')}`);
  const data = isObj(body.data) ? body.data : {};
  if (data.biz_code !== undefined && num(data.biz_code) !== 0) {
    throw new ProviderFailure('server', `DeepSeek console: biz_code ${String(data.biz_code)} ${String(data.biz_msg ?? '')}`);
  }
  return data.biz_data;
}

export async function fetchWeb(ctx: ProviderContext, token: string): Promise<WebSnapshot> {
  const today = gmt8DayStart(ctx.now());
  const q = `start=${today - 6 * 86400}&end=${today + 86400}&tz=${TZ}`;
  const [summaryRes, costRes, amountRes] = await Promise.allSettled([
    platformGet(ctx, token, '/users/get_user_summary'),
    platformGet(ctx, token, `/usage/by_api_key/cost?${q}`),
    platformGet(ctx, token, `/usage/by_api_key/amount?${q}`),
  ]);
  for (const r of [summaryRes, costRes, amountRes]) {
    if (r.status === 'rejected' && r.reason instanceof ProviderFailure && (r.reason.code === 'auth' || r.reason.code === 'network')) throw r.reason;
  }
  if (summaryRes.status === 'rejected') throw summaryRes.reason;
  const summary = parseSummary(summaryRes.value);
  if (costRes.status === 'rejected' || amountRes.status === 'rejected') return { summary };
  return { summary, usage: { cost: parseCostByDay(costRes.value, summary.currency), amount: parseUsageByDay(amountRes.value), today } };
}

async function fetchOfficial(ctx: ProviderContext, key: string): Promise<BalanceResponse> {
  return httpJson<BalanceResponse>(OFFICIAL, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: ctx.signal }, 'DeepSeek', ctx.fetch);
}

export const deepseek: Provider = {
  id: 'deepseek',
  isConfigured: (ctx) => !!ctx.getSecret('deepseek.platformToken') || !!ctx.getSecret('deepseek.apiKey'),

  async fetch(ctx) {
    const token = ctx.getSecret('deepseek.platformToken');
    const key = ctx.getSecret('deepseek.apiKey');
    if (!token && !key) throw new ProviderFailure('config', 'DeepSeek: not signed in');

    let webFailure: ProviderFailure | null = null;
    if (token) {
      try {
        return buildWebData(await fetchWeb(ctx, token), false);
      } catch (e) {
        if (!(e instanceof ProviderFailure)) throw e;
        webFailure = e;
      }
    }
    if (!key) throw webFailure!;
    if (webFailure?.code === 'network') throw webFailure;

    const res = await fetchOfficial(ctx, key);
    const primary = res.balance_infos?.find((i) => i.currency === 'CNY') ?? res.balance_infos?.[0];
    if (primary) ctx.history.record(`deepseek.${primary.currency}`, parseFloat(primary.total_balance));
    const hist = primary ? ctx.history.get(`deepseek.${primary.currency}`) : [];
    const hint: ProviderData['hint'] = !token
      ? { key: 'hint.deepseek.login', tone: 'info', action: 'login' }
      : webFailure?.code === 'auth'
        ? { key: 'hint.relogin', tone: 'warn', action: 'login' }
        : { key: 'hint.webFailed', tone: 'warn', action: 'login' };
    return buildApiData(res, hist, hint, ctx.now());
  },

  async mock(ctx, scenario) {
    const low = scenario === 'low';
    const now = ctx.now();
    const today = gmt8DayStart(now);
    mockState.requests += Math.floor(Math.random() * 4);
    const add = Math.floor(Math.random() * 90_000);
    mockState.hit += Math.round(add * 0.97);
    mockState.miss += Math.round(add * 0.03);
    mockState.response += Math.floor(add * 0.05);
    mockState.costToday += add * 0.0000011;
    const past = [3.1, 5.4, 2.2, 7.9, 4.6, 6.3];
    const costBuckets = past.map((c, i) => ({ time: today - (6 - i) * 86400, cost: String(c) }));
    costBuckets.push({ time: today, cost: mockState.costToday.toFixed(4) });
    const summary = {
      normal_wallets: [{ currency: 'CNY', balance: low ? (6.2 - (mockState.costToday - 5.92)).toFixed(2) : (18.58 - (mockState.costToday - 5.92)).toFixed(2), token_estimation: '0' }],
      bonus_wallets: [{ currency: 'CNY', balance: '0.00' }],
      total_costs: [{ currency: 'CNY', amount: (42.39 + (mockState.costToday - 5.92)).toFixed(4) }],
    };
    const cost = { data: [{ currency: 'CNY', series: [{ api_key: { name: 'demo' }, model: 'deepseek-chat', buckets: costBuckets }] }] };
    const amount = {
      series: [
        {
          buckets: [
            { time: today, usage: { REQUEST: mockState.requests, PROMPT_CACHE_HIT_TOKEN: mockState.hit, PROMPT_CACHE_MISS_TOKEN: mockState.miss, RESPONSE_TOKEN: mockState.response } },
          ],
        },
      ],
    };
    return buildWebData(
      { summary: parseSummary(summary), usage: { cost: parseCostByDay(cost, 'CNY'), amount: parseUsageByDay(amount), today } },
      true,
    );
  },
};

const mockState = { requests: 462, hit: 55_300_000, miss: 1_150_000, response: 2_090_888, costToday: 5.92 };
