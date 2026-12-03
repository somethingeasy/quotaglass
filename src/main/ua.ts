const OS: Record<string, string> = {
  win32: 'Windows NT 10.0; Win64; x64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64',
};

/**
 * A plain Chrome user agent. Electron's default one carries an "Electron/x" token that some
 * sign-in and bot-protection pages treat as an automated client.
 */
export function chromeUserAgent(): string {
  const v = process.versions.chrome ?? '131.0.0.0';
  return `Mozilla/5.0 (${OS[process.platform] ?? OS.linux}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v} Safari/537.36`;
}
