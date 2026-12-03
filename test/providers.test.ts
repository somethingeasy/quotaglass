import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultDisplay, normalizeDisplay } from '../src/shared/catalog';
import { buildWebData, deepseek, deriveDailySpend, fetchWeb, gmt8DayStart, parseCostByDay, parseSummary, parseUsageByDay } from '../src/main/providers/deepseek';
import { MOCK_GROK_TEXT, buildGrokData, grok, pageToData, parseCredits, parseGrokDashboardText, parseSubscriptions } from '../src/main/providers/grok';
import { ProviderFailure, type GrokPage, type HistoryPoint, type ProviderContext } from '../src/main/providers/types';
import type { GaugeMetric, ValueMetric } from '../src/shared/types';

type Route = (url: string, init?: RequestInit) => { status?: number; body: unknown };

function stub(routes: Record<string, Route>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, init });
    const key = Object.keys(routes).find((k) => u.startsWith(k));
    if (!key) throw new TypeError(`unexpected fetch ${u}`);
    const { status = 200, body } = routes[key](u, init);
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { f, calls };
}

const NOW = Date.UTC(2026, 11, 2, 6, 0, 0); // 2026-12-02 14:00 in GMT+8
const TODAY = gmt8DayStart(NOW);

function ctx(secrets: Record<string, string>, fetchImpl: typeof fetch, options: Record<string, string> = {}, grokPage?: GrokPage): ProviderContext {
  const hist = new Map<string, HistoryPoint[]>();
  const store = { ...secrets };
  return {
    options,
    getSecret: (n) => store[n] ?? null,
    setSecret: (n, v) => {
      if (v === null) delete store[n];
      else store[n] = v;
    },
    history: {
      record: (k, v) => hist.set(k, [...(hist.get(k) ?? []), { t: NOW, v }]),
      get: (k) => hist.get(k) ?? [],
      seed: (k, p) => hist.set(k, p),
    },
    signal: new AbortController().signal,
    fetch: fetchImpl,
    web: { grokDashboard: async () => grokPage ?? { url: '', text: '', loggedOut: true, subscriptions: null, credits: null, cookies: null } },
    now: () => NOW,
  };
}

const metric = <T extends { id: string }>(list: T[], id: string) => list.find((m) => m.id === id);

const envelope = (biz: unknown) => ({ code: 0, msg: '', data: { biz_code: 0, biz_msg: '', biz_data: biz } });
const SUMMARY = { normal_wallets: [{ currency: 'CNY', balance: '88.50' }], bonus_wallets: [{ currency: 'CNY', balance: '1.50' }], total_costs: [{ currency: 'CNY', amount: '412.37' }] };
const COST = { data: [{ currency: 'CNY', series: [{ buckets: [{ time: TODAY - 86400, cost: '3.1' }, { time: TODAY, cost: '1.25' }, { time: TODAY, cost: '0.25' }] }] }] };
const AMOUNT = {
  series: [
    {
      buckets: [
        { time: TODAY - 86400, usage: { REQUEST: 9, PROMPT_CACHE_HIT_TOKEN: 10, PROMPT_CACHE_MISS_TOKEN: 10, RESPONSE_TOKEN: 5 } },
        { time: TODAY, usage: { REQUEST: 40, PROMPT_CACHE_HIT_TOKEN: 900, PROMPT_CACHE_MISS_TOKEN: 100, RESPONSE_TOKEN: 200 } },
        { time: TODAY, usage: { REQUEST: 2, PROMPT_CACHE_HIT_TOKEN: 100, PROMPT_CACHE_MISS_TOKEN: 100, RESPONSE_TOKEN: 50 } },
      ],
    },
  ],
};

const platformRoutes = (over: Partial<Record<'summary' | 'cost' | 'amount', Route>> = {}): Record<string, Route> => ({
  'https://platform.deepseek.com/api/v0/users/get_user_summary': over.summary ?? (() => ({ body: envelope(SUMMARY) })),
  'https://platform.deepseek.com/api/v0/usage/by_api_key/cost': over.cost ?? (() => ({ body: envelope(COST) })),
  'https://platform.deepseek.com/api/v0/usage/by_api_key/amount': over.amount ?? (() => ({ body: envelope(AMOUNT) })),
});

describe('deepseek web parsers', () => {
  it('uses GMT+8 day boundaries', () => {
    const t = Date.UTC(2026, 11, 1, 16, 30); // 2026-12-02 00:30 in GMT+8
    assert.equal(gmt8DayStart(t), Date.UTC(2026, 11, 1, 16, 0) / 1000);
  });

  it('parses the user summary wallets and total cost', () => {
    const s = parseSummary(SUMMARY);
    assert.deepEqual(s, { currency: 'CNY', topup: 88.5, granted: 1.5, totalCost: 412.37 });
  });

  it('rejects an unrecognised summary with a parse error', () => {
    assert.throws(() => parseSummary({ hello: 1 }), (e: ProviderFailure) => e.code === 'parse');
  });

  it('sums cost and usage buckets per GMT+8 day', () => {
    assert.equal(parseCostByDay(COST, 'CNY').get(TODAY), 1.5);
    const u = parseUsageByDay(AMOUNT).get(TODAY)!;
    assert.deepEqual(u, { requests: 42, hit: 1000, miss: 200, response: 250 });
  });

  it('builds the metrics the usage page shows, with cache hit = hit / (hit + miss)', () => {
    const data = buildWebData({ summary: parseSummary(SUMMARY), usage: { cost: parseCostByDay(COST, 'CNY'), amount: parseUsageByDay(AMOUNT), today: TODAY } }, false);
    const v = (id: string) => metric(data.metrics, id) as ValueMetric;
    assert.equal(v('topup').amount, 88.5);
    assert.equal(v('cost_total').amount, 412.37);
    assert.equal(v('cost_today').amount, 1.5);
    assert.equal(v('requests_today').amount, 42);
    assert.equal(v('tokens_today').amount, 1450);
    assert.ok(Math.abs(v('cache_hit').amount! - (1000 / 1200) * 100) < 1e-9);
    assert.equal(data.unverified, true);
    assert.equal(data.source, 'web');
  });

  it('shows "no data" for the cache rate when nothing was sent today', () => {
    const data = buildWebData({ summary: parseSummary(SUMMARY), usage: { cost: new Map(), amount: new Map(), today: TODAY } }, false);
    assert.equal((metric(data.metrics, 'cache_hit') as ValueMetric).text, 'common.noData');
    assert.equal((metric(data.metrics, 'requests_today') as ValueMetric).amount, 0);
  });
});

describe('deepseek provider', () => {
  it('reads the console API with the bearer token', async () => {
    const { f, calls } = stub(platformRoutes());
    const d = await deepseek.fetch(ctx({ 'deepseek.platformToken': 'tok' }, f));
    assert.equal((metric(d.metrics, 'requests_today') as ValueMetric).amount, 42);
    const h = calls[0].init?.headers as Record<string, string>;
    assert.equal(h.Authorization, 'Bearer tok');
    assert.match(calls[1].url, /tz=28800/);
  });

  it('maps console code 40003 to auth and falls back to the API key with a re-login hint', async () => {
    const { f } = stub({
      ...platformRoutes({ summary: () => ({ body: { code: 40003, msg: 'Authorization Failed (invalid token)', data: null } }) }),
      'https://api.deepseek.com/user/balance': () => ({
        body: { is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '110.00', granted_balance: '10.00', topped_up_balance: '100.00' }] },
      }),
    });
    const d = await deepseek.fetch(ctx({ 'deepseek.platformToken': 'old', 'deepseek.apiKey': 'sk-1' }, f));
    assert.equal(d.hint?.key, 'hint.relogin');
    assert.equal(d.source, 'api');
    assert.equal((metric(d.metrics, 'topup') as ValueMetric).amount, 100);
  });

  it('surfaces auth when only an expired token exists', async () => {
    const { f } = stub(platformRoutes({ summary: () => ({ body: { code: 40002, msg: 'Missing Token', data: null } }) }));
    await assert.rejects(deepseek.fetch(ctx({ 'deepseek.platformToken': 'old' }, f)), (e: ProviderFailure) => e.code === 'auth');
  });

  it('keeps the balance when the usage endpoints fail', async () => {
    const { f } = stub(platformRoutes({ cost: () => ({ status: 500, body: {} }) }));
    const d = await deepseek.fetch(ctx({ 'deepseek.platformToken': 'tok' }, f));
    assert.equal((metric(d.metrics, 'topup') as ValueMetric).amount, 88.5);
    assert.equal(metric(d.metrics, 'requests_today'), undefined);
    assert.ok(d.notes.some((n) => n.key === 'note.deepseek.noUsage'));
  });

  it('does not hide network errors behind the API key fallback', async () => {
    const f = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await assert.rejects(deepseek.fetch(ctx({ 'deepseek.platformToken': 'tok', 'deepseek.apiKey': 'k' }, f)), (e: ProviderFailure) => e.code === 'network');
  });

  it('API key only: balance, a login hint and bearer auth', async () => {
    const { f, calls } = stub({
      'https://api.deepseek.com/user/balance': () => ({
        body: { is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '110.00', granted_balance: '10.00', topped_up_balance: '100.00' }] },
      }),
    });
    const d = await deepseek.fetch(ctx({ 'deepseek.apiKey': 'sk-test' }, f));
    assert.equal((metric(d.metrics, 'balance_total') as ValueMetric).amount, 110);
    assert.equal(d.hint?.key, 'hint.deepseek.login');
    assert.equal((calls[0].init?.headers as Record<string, string>).Authorization, 'Bearer sk-test');
  });

  it('maps a 401 from the official API to auth', async () => {
    const { f } = stub({ 'https://api.deepseek.com': () => ({ status: 401, body: { error: 'bad key' } }) });
    await assert.rejects(deepseek.fetch(ctx({ 'deepseek.apiKey': 'x' }, f)), (e: ProviderFailure) => e.code === 'auth');
  });

  it('derives daily spend from balance drops and ignores top-ups', () => {
    const now = new Date(2026, 11, 2, 15).getTime();
    const day = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const pts: HistoryPoint[] = [
      { t: day(1, 9), v: 100 },
      { t: day(1, 20), v: 95 },
      { t: day(2, 8), v: 90 },
      { t: day(2, 9), v: 190 },
      { t: day(2, 12), v: 187.5 },
    ];
    const { series } = deriveDailySpend(pts, 7, now);
    assert.equal(series[5].v, 5);
    assert.equal(series[6].v, 7.5);
  });

  it('mock mode goes through the same parsers', async () => {
    const d = await deepseek.mock(ctx({}, fetch), 'ok');
    assert.ok(metric(d.metrics, 'cache_hit'));
    assert.equal(d.unverified, false);
  });

  it('fetchWeb is callable directly', async () => {
    const { f } = stub(platformRoutes());
    const snap = await fetchWeb(ctx({}, f), 'tok');
    assert.ok(snap.usage);
  });
});

describe('grok', () => {
  it('parses the dashboard text from the reference screenshot', () => {
    const p = parseGrokDashboardText(MOCK_GROK_TEXT, NOW);
    assert.equal(p.plan, 'Premium');
    assert.equal(p.status, 'Canceling');
    assert.equal(p.weeklyPercent, 10);
    assert.deepEqual(p.breakdown, [{ label: 'Grok Bot', value: 9 }, { label: 'Cursor', value: 1 }]);
    assert.equal(p.resetsRaw, 'Dec 3');
    assert.equal(p.planEndRaw, 'Jan 30, 2027');
    assert.equal(new Date(p.planEndMs!).getFullYear(), 2027);
    assert.equal(new Date(p.resetsMs!).getDate(), 3);
  });

  it('parses text where plan and status share a line, and a different breakdown', () => {
    const p = parseGrokDashboardText('Current plan\nSuperGrok Active\n42%\nof weekly included usage\nResets Jan 5\nGrok Bot 30%\nImagine 12%\nPlan renews Feb 1, 2027', NOW);
    assert.equal(p.plan, 'SuperGrok');
    assert.equal(p.status, 'Active');
    assert.equal(p.weeklyPercent, 42);
    assert.equal(p.breakdown.length, 2);
    assert.equal(p.planEndKind, 'renews');
  });

  it('builds metrics with a segmented gauge', () => {
    const d = buildGrokData(parseGrokDashboardText(MOCK_GROK_TEXT, NOW), false);
    const weekly = metric(d.metrics, 'weekly') as GaugeMetric;
    assert.equal(weekly.used, 10);
    assert.equal(weekly.total, 100);
    assert.deepEqual(weekly.segments, [{ label: 'Grok Bot', value: 9 }, { label: 'Cursor', value: 1 }]);
    const plan = metric(d.metrics, 'plan') as ValueMetric;
    assert.equal(plan.raw, 'Premium');
    assert.equal(plan.sub?.key, 'grok.status.canceling');
    assert.equal((metric(d.metrics, 'planEnd') as ValueMetric).unit, 'date');
    assert.equal(d.unverified, true);
  });

  it('throws a parse error when the page has no recognisable plan data', () => {
    assert.throws(() => buildGrokData(parseGrokDashboardText('Welcome back!', NOW), false), (e: ProviderFailure) => e.code === 'parse');
  });

  it('fills gaps from /rest/subscriptions and /rest/grok/credits', () => {
    const subs = parseSubscriptions({ subscriptions: [{ tier: 'SUBSCRIPTION_TIER_GROK_PRO', status: 'SUBSCRIPTION_STATUS_ACTIVE', stripe: { currentPeriodEnd: '2027-01-30T00:00:00Z' } }] });
    assert.equal(subs?.status, 'Active');
    assert.ok(subs?.endMs);
    const credits = parseCredits({ creditUsagePercent: 12, productUsage: [{ product: 'PRODUCT_GROK_BOT', usagePercent: 9 }] });
    assert.equal(credits?.percent, 12);
    assert.equal(credits?.breakdown[0].value, 9);
    const d = buildGrokData({ breakdown: [] }, false, { subs, credits });
    assert.equal((metric(d.metrics, 'weekly') as GaugeMetric).used, 12);
  });

  it('treats a sign-in redirect as an expired session', async () => {
    const page: GrokPage = { url: 'https://accounts.x.ai/sign-in', text: 'Sign in', loggedOut: true, subscriptions: null, credits: null, cookies: null };
    assert.throws(() => pageToData(page, NOW), (e: ProviderFailure) => e.code === 'auth');
    await assert.rejects(grok.fetch(ctx({ 'grok.cookies': '[]' }, fetch, {}, page)), (e: ProviderFailure) => e.code === 'auth');
  });

  it('stores rotated cookies returned by the web bridge', async () => {
    const page: GrokPage = { url: 'https://grok.com/dashboard', text: MOCK_GROK_TEXT, loggedOut: false, subscriptions: null, credits: null, cookies: '[{"name":"sso","new":1}]' };
    const c = ctx({ 'grok.cookies': '[{"name":"sso"}]' }, fetch, {}, page);
    const d = await grok.fetch(c);
    assert.equal(c.getSecret('grok.cookies'), page.cookies);
    assert.equal((metric(d.metrics, 'weekly') as GaugeMetric).used, 10);
  });

  it('requires a login', async () => {
    await assert.rejects(grok.fetch(ctx({}, fetch)), (e: ProviderFailure) => e.code === 'config');
  });
});

describe('display settings', () => {
  it('defaults hide the optional metrics', () => {
    const d = defaultDisplay();
    assert.ok(d.metrics.deepseek.hidden.includes('trend'));
    assert.equal(d.layout, 'standard');
    assert.deepEqual(d.cardOrder, ['deepseek', 'grok']);
  });
  it('drops unknown ids and appends new ones when normalising old settings', () => {
    const d = normalizeDisplay({
      layout: 'compact',
      cardOrder: ['grok', 'bogus' as never],
      metrics: { grok: { order: ['reset', 'nope', 'plan'], hidden: ['plan', 'nope'] } } as never,
    });
    assert.equal(d.layout, 'compact');
    assert.deepEqual(d.cardOrder, ['grok', 'deepseek']);
    assert.deepEqual(d.metrics.grok.order, ['reset', 'plan', 'weekly', 'planEnd']);
    assert.deepEqual(d.metrics.grok.hidden, ['plan']);
    assert.ok(d.metrics.deepseek.order.includes('cache_hit'));
  });
});

describe('mock low-quota scenario', () => {
  it('deepseek mock shows a low top-up balance', async () => {
    const d = await deepseek.mock(ctx({}, fetch), 'low');
    assert.ok((metric(d.metrics, 'topup') as ValueMetric).amount! < 10);
    const ok = await deepseek.mock(ctx({}, fetch), 'ok');
    assert.ok((metric(ok.metrics, 'topup') as ValueMetric).amount! > 10);
  });
  it('grok mock shows high weekly usage', async () => {
    const d = await grok.mock(ctx({}, fetch), 'low');
    const g = metric(d.metrics, 'weekly') as GaugeMetric;
    assert.equal(g.used, 86);
    assert.deepEqual(g.segments?.map((x) => x.value), [79, 7]);
  });
});
