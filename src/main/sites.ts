/**
 * Where the two services sign in and how to recognise their cookies. The real addresses are fixed; the
 * tests and the demo video (QG_TEST_HOOKS=1) can point them at scripts/fake-site.mjs with QG_FAKE_SITE so the browser sign-in can be
 * shown end to end without an account.
 */
export interface Sites {
  deepseek: { signInUrl: string; host: RegExp };
  /** browserLoginUrl: what the external browser opens; the real site starts at the home page so Grok runs its own sign-in redirect */
  grok: { signInUrl: string; browserLoginUrl: string; dashboardUrl: string; host: RegExp };
}

const REAL: Sites = {
  deepseek: { signInUrl: 'https://platform.deepseek.com/sign_in', host: /(^|\.)deepseek\.com$/ },
  grok: { signInUrl: 'https://grok.com/sign-in', browserLoginUrl: 'https://grok.com/', dashboardUrl: 'https://grok.com/dashboard', host: /(^|\.)(grok\.com|x\.ai)$/ },
};

export function sites(env: NodeJS.ProcessEnv = process.env): Sites {
  const fake = env.QG_TEST_HOOKS === '1' ? env.QG_FAKE_SITE : undefined;
  if (!fake) return REAL;
  const base = fake.replace(/\/+$/, '');
  const host = /^(127\.0\.0\.1|localhost)$/;
  return {
    deepseek: { signInUrl: `${base}/deepseek/sign_in`, host },
    grok: { signInUrl: `${base}/grok/sign-in`, browserLoginUrl: `${base}/grok/sign-in`, dashboardUrl: `${base}/grok/dashboard`, host },
  };
}

export const DEEPSEEK_TOKEN_JS = `(() => {
  try {
    const raw = localStorage.getItem('userToken');
    if (!raw) return null;
    let v = raw;
    try { const j = JSON.parse(raw); v = (j && (j.value ?? j.token)) || (typeof j === 'string' ? j : null); } catch {}
    return typeof v === 'string' && v.length > 20 ? v : null;
  } catch { return null; }
})()`;
