import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
// @ts-expect-error plain ESM helper without types
import { startFakeSite } from '../scripts/fake-site.mjs';
import { Browser, closeAllBrowsers } from '../src/main/browser/cdp';
import { findBrowser } from '../src/main/browser/locate';
import { loginProfileDir, loginWithBrowser, removeLoginProfile } from '../src/main/browser/login';
import { grokDashboardViaBrowser, probeDeepSeek, probeGrok } from '../src/main/browser/session';
import { sites, type Sites } from '../src/main/sites';

const found = findBrowser({ platform: process.platform, env: process.env, exists: (p) => fs.existsSync(p) });
const skip = found ? false : 'no Chrome / Edge installed';
// the CI / cloud sandbox runs as root, where Chromium refuses to start without this flag
const extraArgs = process.platform === 'linux' ? ['--no-sandbox'] : [];

interface Fake {
  url: string;
  state: { dashboardHits: number; lastUserAgent: string };
  close(): Promise<void>;
}

describe('real browser over CDP, against the local stand-in site', { skip }, () => {
  let site: Fake;
  let s: Sites;
  const ready = (async () => {
    site = (await startFakeSite(0)) as Fake;
    s = sites({ QG_TEST_HOOKS: '1', QG_FAKE_SITE: site.url } as NodeJS.ProcessEnv);
  })();
  after(async () => {
    await closeAllBrowsers();
    await site?.close();
  });

  it('sites() only honours the fake site when test hooks are on', () => {
    assert.match(sites({ QG_FAKE_SITE: 'http://127.0.0.1:1' } as NodeJS.ProcessEnv).grok.signInUrl, /^https:\/\/grok\.com/);
  });

  it('the real Grok sign-in opens the home page (Grok adds its own sign-in redirect), not a webview URL', () => {
    const g = sites({} as NodeJS.ProcessEnv).grok;
    assert.equal(g.browserLoginUrl, 'https://grok.com/');
    assert.doesNotMatch(g.browserLoginUrl, /mwbv/);
  });

  it('the interactive login window does not advertise automation (navigator.webdriver is false)', async () => {
    await ready;
    let seen: unknown = 'unset';
    const { done } = loginWithBrowser({
      exe: found!.path,
      url: s.grok.signInUrl,
      extraArgs: [...extraArgs, '--headless=new'],
      pollMs: 150,
      timeoutMs: 20_000,
      probe: async (b) => {
        const page = await b.firstPage();
        seen = await page.evaluate('navigator.webdriver');
        return { secret: 'x' };
      },
    });
    assert.equal((await done).ok, true);
    assert.equal(seen, false);
    const plain = await Browser.launch({ exe: found!.path, headless: true, extraArgs });
    assert.equal(await (await plain.firstPage()).evaluate('navigator.webdriver'), true);
    await plain.close();
  });

  it('a persistent profile keeps its cookies between launches and is removed on sign-out', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-userdata-'));
    const dir = loginProfileDir(userData, 'grok');
    assert.equal(dir, path.join(userData, 'browser-profiles', 'grok'));
    const cookie = { name: 'persist', value: 'yes', domain: '127.0.0.1', path: '/', expires: Math.floor(Date.now() / 1000) + 3600 };
    const first = await Browser.launch({ exe: found!.path, headless: true, extraArgs, userDataDir: dir });
    await first.setCookies([cookie]);
    await first.close();
    assert.ok(fs.existsSync(dir), 'profile is kept after close');
    assert.equal(fs.existsSync(path.join(dir, 'DevToolsActivePort')), false);
    const second = await Browser.launch({ exe: found!.path, headless: true, extraArgs, userDataDir: dir });
    assert.ok((await second.cookies()).some((c) => c.name === 'persist' && c.value === 'yes'));
    await second.close();
    await removeLoginProfile(userData, 'grok');
    assert.equal(fs.existsSync(dir), false);
    fs.rmSync(userData, { recursive: true, force: true });
  });

  it('launches with a temporary profile, reads the real user agent and removes the profile on close', async () => {
    const b = await Browser.launch({ exe: found!.path, headless: true, extraArgs });
    const dir = b.profileDir;
    assert.ok(fs.existsSync(dir));
    const v = await b.version();
    assert.match(v.userAgent, /Chrome\/\d+/);
    await b.close();
    assert.equal(fs.existsSync(dir), false);
  });

  it('DeepSeek: signs in on the page, then reads the token from localStorage', async () => {
    await ready;
    const { done } = loginWithBrowser({
      exe: found!.path,
      url: s.deepseek.signInUrl,
      extraArgs: [...extraArgs, '--headless=new'],
      pollMs: 150,
      timeoutMs: 30_000,
      probe: async (b) => {
        const page = await b.firstPage();
        // stand-in for the human clicking the button
        await page.evaluate("document.getElementById('go') && document.getElementById('go').click()");
        return probeDeepSeek(b, s);
      },
    });
    const r = await done;
    assert.equal(r.ok, true, r.message);
    assert.equal(r.secret, 'demo-deepseek-token-0123456789abcdef');
    assert.match(r.userAgent ?? '', /Chrome\//);
  });

  it('Grok: reads httpOnly cookies (sso, cf_clearance) that page JavaScript cannot see', async () => {
    await ready;
    let clicked = false;
    const { done } = loginWithBrowser({
      exe: found!.path,
      url: s.grok.signInUrl,
      extraArgs: [...extraArgs, '--headless=new'],
      pollMs: 200,
      timeoutMs: 30_000,
      probe: async (b) => {
        const page = await b.firstPage();
        if (!clicked) {
          await page.evaluate("document.querySelector('form button').click()");
          clicked = true;
        }
        return probeGrok(b, s);
      },
    });
    const r = await done;
    assert.equal(r.ok, true, r.message);
    const jar = JSON.parse(r.secret ?? '[]') as { name: string; httpOnly: boolean }[];
    assert.deepEqual(jar.map((c) => c.name).sort(), ['cf_clearance', 'sso']);
    assert.ok(jar.every((c) => c.httpOnly));
  });

  it('Grok refresh: a headless browser with the saved cookies and user agent reads the dashboard', async () => {
    await ready;
    const cookies = JSON.stringify([
      { name: 'sso', value: 'demo-sso-cookie-0123456789', domain: '127.0.0.1', path: '/', secure: false, httpOnly: true },
      { name: 'cf_clearance', value: 'demo-clearance', domain: '127.0.0.1', path: '/', secure: false, httpOnly: true },
    ]);
    const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 QGTEST';
    const page = await grokDashboardViaBrowser(cookies, ua, new AbortController().signal, { exe: found!.path, sites: s, extraArgs });
    assert.equal(page.loggedOut, false);
    assert.match(page.text, /Weekly included usage/i);
    assert.equal(site.state.lastUserAgent, ua);
    assert.ok(page.cookies && JSON.parse(page.cookies).some((c: { name: string }) => c.name === 'sso'));
  });

  it('Grok refresh: without a valid session the site redirects to sign-in and it is reported as signed out', async () => {
    await ready;
    const page = await grokDashboardViaBrowser('[{"name":"x","value":"y","domain":"127.0.0.1","path":"/"}]', null, new AbortController().signal, { exe: found!.path, sites: s, extraArgs });
    assert.equal(page.loggedOut, true);
    assert.equal(page.cookies, null);
  });

  it('Grok refresh: a Cloudflare style challenge page is an auth error', async () => {
    await ready;
    const cookies = JSON.stringify([{ name: 'sso', value: 'v', domain: '127.0.0.1', path: '/', secure: false }]);
    await assert.rejects(grokDashboardViaBrowser(cookies, null, new AbortController().signal, { exe: found!.path, sites: s, extraArgs }), /Cloudflare/);
  });

  it('cancelling a headed-style login closes the browser and reports "cancelled"', async () => {
    await ready;
    const { handle, done } = loginWithBrowser({ exe: found!.path, url: s.grok.signInUrl, extraArgs: [...extraArgs, '--headless=new'], pollMs: 100, probe: async () => null });
    setTimeout(() => handle.cancel(), 800);
    const r = await done;
    assert.equal(r.message, 'cancelled');
  });

  it('a browser that cannot be started is reported, not thrown', async () => {
    const r = await loginWithBrowser({ exe: '/nonexistent/chrome', url: 'about:blank', probe: async () => null }).done;
    assert.equal(r.ok, false);
    assert.match(r.message, /^start-failed/);
  });
});
