# Contributing

* `npm ci` then `npm run typecheck && npm test && npm run build` must pass before a PR.
* Parsers live in `src/main/providers/*.ts` and are tested with stubbed fetch / sample text in `test/providers.test.ts`. If DeepSeek or Grok change their pages, add a **sanitized** new sample (no tokens, cookies, e-mail addresses or account ids) and adjust the parser.
* Alert logic is pure code in `src/shared/alerts.ts` (tests in `test/alerts.test.ts`); Windows helpers in `src/main/platform.ts` (tests in `test/platform.test.ts`).
* Never commit secrets or real session data. Secrets are only ever stored through `safeStorage` in the main process.
* UI strings go in `src/shared/i18n.ts` (zh and en).

## Testing browser sign-in without real accounts

`node scripts/fake-site.mjs 8765` starts a local stand-in for the sign-in and dashboard pages. Run the app with `QG_TEST_HOOKS=1 QG_FAKE_SITE=http://127.0.0.1:8765` (add `QG_BROWSER_ARGS=--no-sandbox` when running as root on Linux, or `QG_NO_BROWSER=1` to simulate a missing browser). `test/cdp.test.ts` drives a real Chrome against the same site and skips itself if no browser is installed.
