import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { makeT } from '../src/shared/i18n';

describe('browser sign-in strings', () => {
  const keys = [
    'settings.web.login', 'settings.web.relogin', 'settings.web.status.progress', 'settings.web.status.in', 'settings.web.status.expired',
    'settings.web.noBrowser', 'settings.web.alt.embedded.warn', 'settings.web.err.no-browser', 'settings.web.err.browser-closed',
    'settings.web.alt.guide.grok', 'settings.web.alt.guide.deepseek', 'import.ok.token', 'import.ok.cookies', 'import.err.noSso', 'status.loggingIn',
  ];
  it('exist in Chinese and English', () => {
    for (const lang of ['zh', 'en'] as const) {
      const t = makeT(lang);
      for (const k of keys) assert.notEqual(t(k), k, `${lang} ${k}`);
    }
  });
  it('use the agreed wording in Chinese', () => {
    const t = makeT('zh');
    assert.equal(t('settings.web.login'), '用浏览器登录');
    assert.match(t('settings.web.status.expired'), /会话已过期/);
    assert.match(t('settings.web.alt.embedded.warn'), /Cloudflare/);
  });
});
