// A tiny local stand-in for the DeepSeek console and grok.com sign-in, used by the integration tests and
// by the demo video. It is NOT the real service: it only lets the browser sign-in code be exercised
// end to end (real Chromium, real cookies, real localStorage) without any account.
//   node scripts/fake-site.mjs 8765      then run the app with QG_TEST_HOOKS=1 QG_FAKE_SITE=http://127.0.0.1:8765
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const banner = (what) =>
  `<div style="font:13px system-ui;background:#fff3cd;color:#664d03;padding:8px 14px;border-bottom:1px solid #ecd98a">QuotaGlass local test page &mdash; stand-in for ${what}, not the real site</div>`;

const page = (title, body) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;font:16px system-ui;background:#0f1117;color:#e8e8ee">${body}</body>`;

const DASHBOARD_TEXT = `Current plan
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

export function startFakeSite(port = 0) {
  const state = { signedIn: { deepseek: 0, grok: 0 }, dashboardHits: 0, lastUserAgent: '' };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const cookies = Object.fromEntries((req.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]));
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', ...headers });
      res.end(body);
    };
    if (url.pathname === '/deepseek/sign_in') {
      return send(
        200,
        page(
          'DeepSeek sign in (test)',
          banner('platform.deepseek.com') +
            `<div style="padding:40px"><h1>Sign in to DeepSeek (test)</h1><button id="go" style="font-size:18px;padding:10px 22px" onclick="localStorage.setItem('userToken', JSON.stringify({value:'demo-deepseek-token-0123456789abcdef', __version:'0'})); document.getElementById('msg').textContent='Signed in. You can return to QuotaGlass.'">Sign in (demo)</button><p id="msg"></p></div>`,
        ),
      );
    }
    if (url.pathname === '/grok/sign-in') {
      return send(
        200,
        page(
          'Grok sign in (test)',
          banner('grok.com') +
            `<div style="padding:40px"><h1>Sign in to Grok (test)</h1><form method="post" action="/grok/login"><button style="font-size:18px;padding:10px 22px">Sign in (demo)</button></form></div>`,
        ),
      );
    }
    if (url.pathname === '/grok/login') {
      state.signedIn.grok++;
      return send(302, '', {
        location: '/grok/',
        'set-cookie': ['sso=demo-sso-cookie-0123456789; Path=/; HttpOnly', 'cf_clearance=demo-clearance; Path=/; HttpOnly'],
      });
    }
    if (url.pathname === '/grok/' || url.pathname === '/grok') {
      return send(200, page('Grok (test)', banner('grok.com') + `<div style="padding:40px"><h1>Grok home (test)</h1><p>You are signed in.</p></div>`));
    }
    if (url.pathname === '/grok/dashboard') {
      state.dashboardHits++;
      state.lastUserAgent = String(req.headers['user-agent'] ?? '');
      if (!cookies.sso) return send(302, '', { location: '/grok/sign-in' });
      if (!cookies.cf_clearance) {
        return send(200, page('Just a moment...', `<h1>grok.com</h1><h2>Verifying you are human. This may take a few seconds.</h2>`));
      }
      return send(200, page('Dashboard (test)', banner('grok.com/dashboard') + `<pre style="padding:24px;font:16px system-ui">${DASHBOARD_TEXT}</pre>`));
    }
    send(404, 'not found');
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ url: `http://127.0.0.1:${addr.port}`, state, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

if (import.meta.url && import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  startFakeSite(Number(process.argv[2] ?? 8765)).then(({ url }) => console.log(`fake site on ${url}`));
}
