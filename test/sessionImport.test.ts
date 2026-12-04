import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detectDeepSeek, detectGrok, detectSession } from '../src/shared/sessionImport';

const TOKEN = 'abcDEF0123456789abcDEF0123456789xyz';

describe('DeepSeek paste detection', () => {
  it('accepts the bare token, a quoted token and the localStorage JSON', () => {
    for (const text of [TOKEN, `"${TOKEN}"`, `  ${TOKEN}\n`, JSON.stringify({ value: TOKEN, __version: '0' }), JSON.stringify(TOKEN)]) {
      const d = detectDeepSeek(text);
      assert.equal(d.ok, true, text);
      assert.equal(d.secret, TOKEN);
      assert.equal(d.tail, TOKEN.slice(-4));
    }
  });
  it('pulls the bearer token out of a copied request', () => {
    const curl = `curl 'https://platform.deepseek.com/api/v0/users/get_user_summary' \\\n  -H 'accept: */*' \\\n  -H 'authorization: Bearer ${TOKEN}' \\\n  -H 'user-agent: x'`;
    assert.equal(detectDeepSeek(curl).secret, TOKEN);
    assert.equal(detectDeepSeek(`Authorization: Bearer ${TOKEN}`).secret, TOKEN);
  });
  it('handles Chrome "copy as cURL (cmd)" escaping', () => {
    const cmd = `curl ^"https://platform.deepseek.com/api^" ^\n  -H ^"authorization: Bearer ${TOKEN}^" ^\n  -H ^"x: y^"`;
    assert.equal(detectDeepSeek(cmd).secret, TOKEN);
  });
  it('rejects empty, short and free text, and never reports the whole token', () => {
    assert.equal(detectDeepSeek('').key, 'import.err.empty');
    assert.equal(detectDeepSeek('hello world').ok, false);
    assert.equal(detectDeepSeek('short').ok, false);
    const d = detectDeepSeek(TOKEN);
    assert.equal(d.tail?.length, 4);
    assert.ok(!JSON.stringify({ ...d, secret: undefined }).includes(TOKEN));
  });
});

describe('Grok paste detection', () => {
  const header = 'sso=SSOVALUE; sso-rw=SSOVALUE; cf_clearance=CLEAR; _ga=GA1';
  it('reads a bare Cookie header', () => {
    const d = detectGrok(header);
    assert.equal(d.ok, true);
    assert.equal(d.count, 4);
    assert.equal(d.hasClearance, true);
    const cookies = JSON.parse(d.secret ?? '[]') as { name: string; domain: string }[];
    assert.deepEqual(cookies.map((c) => c.name), ['sso', 'sso-rw', 'cf_clearance', '_ga']);
    assert.equal(cookies[0].domain, '.grok.com');
  });
  it('reads "Cookie: ..." and a cURL with the user agent', () => {
    assert.equal(detectGrok(`Cookie: ${header}`).ok, true);
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
    const curl = `curl 'https://grok.com/dashboard' \\\n  -H 'accept: text/html' \\\n  -H 'cookie: ${header}' \\\n  -H 'user-agent: ${ua}' \\\n  --compressed`;
    const d = detectGrok(curl);
    assert.equal(d.ok, true);
    assert.equal(d.userAgent, ua);
    const withB = detectGrok(`curl 'https://grok.com/dashboard' -b '${header}' -H 'user-agent: ${ua}'`);
    assert.equal(withB.ok, true);
    assert.equal(withB.userAgent, ua);
  });
  it('reads a cookie-editor style JSON export and keeps flags', () => {
    const json = JSON.stringify([
      { name: 'sso', value: 'v', domain: '.grok.com', path: '/', secure: true, httpOnly: true, expirationDate: 1900000000, sameSite: 'lax' },
      { name: 'cf_clearance', value: 'c', domain: '.grok.com', path: '/', secure: true, httpOnly: true, sameSite: 'no_restriction' },
    ]);
    const d = detectGrok(json);
    assert.equal(d.ok, true);
    const [a, b] = JSON.parse(d.secret ?? '[]');
    assert.equal(a.httpOnly, true);
    assert.equal(a.sameSite, 'lax');
    assert.equal(a.expirationDate, 1900000000);
    assert.equal(b.sameSite, 'no_restriction');
  });
  it('accepts the sso (and cf_clearance) cookies pasted one per line, or a lone sso token', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzZXNzaW9uIjoiYWJjIn0.c2lnbmF0dXJl';
    const two = detectGrok(`sso=${jwt}\ncf_clearance=CLEAR`);
    assert.equal(two.ok, true);
    assert.deepEqual(
      (JSON.parse(two.secret ?? '[]') as { name: string; value: string }[]).map((c) => [c.name, c.value]),
      [['sso', jwt], ['cf_clearance', 'CLEAR']],
    );
    assert.equal(two.hasClearance, true);
    const lone = detectGrok(`  "${jwt}"  `);
    assert.equal(lone.ok, true);
    assert.equal((JSON.parse(lone.secret ?? '[]') as { name: string }[])[0].name, 'sso');
    assert.equal(detectGrok('some-random-token-without-structure-1234567890').ok, false);
  });
  it('needs the sso cookie and explains what is missing', () => {
    const d = detectGrok('cf_clearance=CLEAR; _ga=GA1');
    assert.equal(d.ok, false);
    assert.equal(d.key, 'import.err.noSso');
    assert.equal(d.count, 2);
    assert.equal(detectGrok('').key, 'import.err.empty');
    assert.equal(detectGrok('not a cookie header at all').ok, false);
    assert.equal(detectGrok('curl https://grok.com/dashboard').ok, false);
  });
  it('dispatches by provider', () => {
    assert.equal(detectSession('grok', header).ok, true);
    assert.equal(detectSession('deepseek', TOKEN).ok, true);
    assert.equal(detectSession('deepseek', header).ok, false);
  });
});
