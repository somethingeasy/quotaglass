# QuotaGlass

A frosted-glass, always-on-top desktop widget (Windows first) that shows your **AI quota**: DeepSeek balance and usage, and Grok plan and weekly usage. Low-balance thresholds raise a Windows notification and turn the card red. Providers are pluggable, so more quota sources can be added later.

Electron + TypeScript + React. Chinese-first UI with English included. MIT licensed.

## Run it (Windows 10/11)

```powershell
winget install OpenJS.NodeJS.LTS     # Node 22+, reopen PowerShell afterwards
npm ci
npm run demo                         # mock data, no accounts needed
npm start                            # real run; click "Sign in with browser" on a card (needs Chrome or Edge)
.\scripts\build-windows.ps1          # build the NSIS installer -> release\QuotaGlass-Setup-<version>-x64.exe
```

If the build fails with `Cannot create symbolic link`, run PowerShell as Administrator or enable Developer Mode. Tagging a commit `v*` makes GitHub Actions build the installer on `windows-latest` and attach it to a GitHub Release.

## How sign-in and data work

Grok sits behind Cloudflare, and its "Verifying you are human" check never completes inside an Electron window.

**Recommended for Grok: paste the cookies.** A browser started by the app with a debugging port is not always let through either (one Windows user got Cloudflare's "Sorry, you have been blocked"). The reliable path: open your **normal Edge** (no app involvement), sign in to grok.com, press F12 → Application → Cookies → `https://grok.com`, copy the value of `sso` (and `cf_clearance` if present), and paste it into Settings → Grok (one `sso=value` per line, or just the sso value; "Copy as cURL" also saves the User-Agent that `cf_clearance` is bound to). The browser sign-in below is an **optional attempt** that may still hit Cloudflare.

Optional browser sign-in, in your **real Edge / Chrome**:

1. Click **Sign in with browser** (home card or Settings). The app finds Edge first, then Chrome, then Brave (or the path you set), and starts it itself with a **persistent profile** under the app data folder (`browser-profiles/<service>`, kept between sign-ins, deleted on sign-out) and `--remote-debugging-port=0` (loopback only), opening the grok.com or platform.deepseek.com sign-in page.
2. You sign in and pass any verification in that window. The app polls it over the Chrome DevTools Protocol: **DeepSeek** reads `localStorage.userToken`; **Grok** reads the cookies (including HttpOnly `sso` / `cf_clearance`) and the real user agent.
3. As soon as the session appears the window is closed (the profile is kept until sign-out). No flag that hides automation is passed: `--disable-blink-features=AutomationControlled` made Edge show an "unsupported command-line flag" banner and Cloudflare block the page. Token / cookies / user agent are stored encrypted with `safeStorage` (DPAPI on Windows). Status: signed out, signing in, signed in, **session expired, sign in again**.

* **DeepSeek** data: plain HTTPS calls with the token to the console's internal JSON endpoints (no browser needed); an official API key is a balance-only fallback.
* **Grok** data: a headless copy of the same Chrome / Edge opens `grok.com/dashboard` with the saved cookies and user agent (DOM parsing plus in-page `/rest/*` calls). If Cloudflare challenges it again, the card says the session expired and you sign in again. Keep the grok.com UI language on English.
* **No Chrome / Edge?** Settings says so clearly. Alternatives: copy from your browser and paste (cURL / Cookie header / token, recognised live), or the embedded window as a last resort, labelled as possibly blocked by Cloudflare.

Limits: the dedicated profile cannot reuse the logins of your everyday browser profile (Chrome 136+ ignores the debugging port on the default profile), and whether headless refresh stays unchallenged on the real grok.com is **unverified**.

These are **unofficial, internal web endpoints** and may change at any time; errors are classified (`auth`, `parse`, `network`, ...) so a site change shows up as "parse failed" rather than wrong numbers.

## Alerts

Each metric has a rule (on/off, direction, threshold). Defaults: DeepSeek top-up balance below 10 CNY and Grok weekly usage above 80%. A rule notifies once on crossing, stays silent while the value remains past the threshold, re-arms only after recovery (with hysteresis), and respects a per-rule cooldown (default 3 h). The settings page has a "test notification" button.

## Status and honesty

Developed and tested on Linux (94 unit tests including integration tests against a real Chrome 157, typecheck, build, mock-mode UI). The browser sign-in was exercised end to end against a **local stand-in site** (`scripts/fake-site.mjs`), not the real services. The Windows installer was cross-built but **not yet run on a real Windows machine**, the browser launch / CDP path has **not been run on Windows**, and the DeepSeek/Grok parsers and Cloudflare behaviour have **not been verified with real accounts**. Acrylic/mica, rounded corners, toasts, autostart, "pin to desktop" and DPAPI all need verification on Windows. See the Chinese [README.md](README.md) for the detailed checklist. Issues and PRs welcome, especially sanitized real response samples for `test/providers.test.ts`.

## Adding a provider

Implement `Provider` (`isConfigured / fetch / mock`) in `src/main/providers/<name>.ts`, register it in `src/main/providers/index.ts`, add its metrics to `src/shared/catalog.ts` and strings to `src/shared/i18n.ts`.
