import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scrapeGrokDashboard, type PageDriver } from '../src/main/grokScrape';
import { MOCK_GROK_TEXT, pageToData } from '../src/main/providers/grok';
import { ProviderFailure } from '../src/main/providers/types';

const noSleep = () => Promise.resolve();

function driver(over: Partial<PageDriver> & { texts?: string[]; urls?: string[] } = {}): PageDriver {
  const texts = [...(over.texts ?? [MOCK_GROK_TEXT])];
  const urls = [...(over.urls ?? ['https://grok.com/dashboard'])];
  return {
    open: async () => undefined,
    url: async () => (urls.length > 1 ? urls.shift()! : urls[0]),
    text: async () => (texts.length > 1 ? texts.shift()! : texts[0]),
    fetchJson: async () => null,
    cookies: async () => [{ name: 'sso', value: 'v', domain: '.grok.com' }],
    ...over,
  };
}

const opts = { dashboardUrl: 'https://grok.com/dashboard', sleep: noSleep, renderTimeoutMs: 200 };

describe('Grok dashboard scrape (driver independent)', () => {
  it('waits for the dashboard to render and returns text, cookies and JSON', async () => {
    const d = driver({ texts: ['', 'Loading', MOCK_GROK_TEXT], fetchJson: async (p) => (p === '/rest/grok/credits' ? { creditUsagePercent: 10 } : null) });
    const page = await scrapeGrokDashboard(d, opts);
    assert.equal(page.loggedOut, false);
    assert.match(page.text, /weekly included usage/i);
    assert.deepEqual(page.credits, { creditUsagePercent: 10 });
    assert.equal(JSON.parse(page.cookies ?? '[]')[0].name, 'sso');
    assert.equal(pageToData(page, Date.now()).metrics.some((m) => m.id === 'weekly'), true);
  });

  it('reports a redirect to sign-in as signed out without reading cookies', async () => {
    const page = await scrapeGrokDashboard(driver({ urls: ['https://grok.com/sign-in?redirect=%2Fdashboard'] }), opts);
    assert.equal(page.loggedOut, true);
    assert.equal(page.cookies, null);
    assert.throws(() => pageToData(page, Date.now()), (e) => e instanceof ProviderFailure && e.code === 'auth');
  });

  it('turns a Cloudflare challenge into an auth failure that tells the user to sign in again', async () => {
    const d = driver({ texts: ['Just a moment...\nVerifying you are human'] });
    await assert.rejects(scrapeGrokDashboard(d, opts), (e) => e instanceof ProviderFailure && e.code === 'auth' && /Cloudflare/.test(e.message));
  });

  it('does not store a cookie jar without the sso cookie', async () => {
    const page = await scrapeGrokDashboard(driver({ cookies: async () => [{ name: 'cf_clearance', value: 'x' }] }), opts);
    assert.equal(page.cookies, null);
  });

  it('fails with a network error when the page never loads', async () => {
    const d = driver({ open: () => new Promise(() => undefined) });
    await assert.rejects(
      scrapeGrokDashboard(d, { ...opts, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))), loadTimeoutMs: 10 }),
      (e) => e instanceof ProviderFailure && e.code === 'network',
    );
  });
});
