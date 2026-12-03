export type ProviderId = 'deepseek' | 'grok';
export const PROVIDER_IDS: ProviderId[] = ['deepseek', 'grok'];

/** Providers that sign in through an in-app browser window instead of an API key. */
export const WEB_PROVIDERS: ProviderId[] = ['deepseek', 'grok'];

export type Unit = 'CNY' | 'USD' | 'percent' | 'count' | 'date';

export type SnapshotStatus = 'ok' | 'unconfigured' | 'error' | 'offline';
/**
 * auth    credential was rejected / the web session expired (UI offers "sign in again")
 * parse   the page or internal API answered, but not in a shape we understand (upstream changed)
 */
export type ErrorCode = 'auth' | 'network' | 'rate' | 'server' | 'config' | 'parse' | 'unknown';

export type Tone = 'ok' | 'warn' | 'bad';

export interface SubText {
  /** i18n key */
  key?: string;
  /** verbatim text, shown when no key */
  raw?: string;
  params?: Record<string, string | number>;
}

interface MetricBase {
  /** stable id, referenced by the display preferences */
  id: string;
  /** i18n key */
  label: string;
}

export interface ValueMetric extends MetricBase {
  kind: 'value';
  amount?: number;
  unit?: Unit;
  /** i18n key (only when `raw` is absent) */
  text?: string;
  /** verbatim text such as a plan name */
  raw?: string;
  params?: Record<string, string | number>;
  tone?: Tone;
  sub?: SubText;
}

export interface GaugeMetric extends MetricBase {
  kind: 'gauge';
  used: number;
  total: number | null;
  unit: Unit;
  /** per-product split of `used`; values are in the same unit as `used` */
  segments?: { label: string; value: number }[];
  sub?: SubText;
}

export interface Series {
  /** i18n key */
  label: string;
  unit: Unit;
  /** one point per day, oldest first */
  points: { t: number; v: number }[];
  /** true when the series is derived locally rather than reported by the API */
  derived?: boolean;
}

export interface ChartMetric extends MetricBase {
  kind: 'chart';
  series: Series;
}

export type Metric = ValueMetric | GaugeMetric | ChartMetric;

export interface Note {
  /** i18n key */
  key: string;
  params?: Record<string, string | number>;
  tone?: 'info' | 'warn';
}

export interface Hint {
  /** i18n key */
  key: string;
  tone: 'info' | 'warn';
  action?: 'login' | 'settings';
}

export interface ProviderData {
  metrics: Metric[];
  /** small chip next to the provider name; `raw` text is shown verbatim */
  badge?: { text: string; raw?: boolean; tone: Tone };
  notes: Note[];
  hint?: Hint;
  account?: string;
  /** where the numbers came from */
  source?: 'web' | 'api';
  /** the data path has never been checked against a real account */
  unverified?: boolean;
}

export interface ProviderError {
  code: ErrorCode;
  message: string;
}

export interface ProviderSnapshot {
  id: ProviderId;
  status: SnapshotStatus;
  mock: boolean;
  fetchedAt: number | null;
  data: ProviderData | null;
  error?: ProviderError;
  /** true when `data` is the last good value kept after a failed refresh */
  stale?: boolean;
}

export type MockScenario = 'ok' | 'low' | 'error' | 'offline' | 'unconfigured';

export interface ProviderSettings {
  enabled: boolean;
  mock: boolean;
  options: Record<string, string>;
}

export type Layout = 'standard' | 'compact';

export interface MetricPrefs {
  /** display order; ids missing here are appended in catalog order */
  order: string[];
  hidden: string[];
}

export interface DisplaySettings {
  layout: Layout;
  cardOrder: ProviderId[];
  metrics: Record<ProviderId, MetricPrefs>;
}

export type WindowMode = 'top' | 'normal' | 'desktop';
/** Windows 11 system backdrop; `auto` picks acrylic where supported. */
export type WindowMaterial = 'auto' | 'acrylic' | 'mica' | 'none';

export interface AlertRuleSettings {
  enabled: boolean;
  threshold: number;
}

export interface AlertSettings {
  /** master switch for system notifications (the red card state stays on) */
  enabled: boolean;
  /** minimum gap between two notifications for the same rule */
  cooldownMinutes: number;
  /** keyed by `<provider>.<metric id>` */
  rules: Record<string, AlertRuleSettings>;
}

export interface AlertEvent {
  key: string;
  provider: ProviderId;
  metric: string;
  direction: 'below' | 'above';
  value: number;
  unit: Unit | undefined;
  threshold: number;
  at: number;
  /** sent from the "test notification" button */
  test?: boolean;
}

export interface Settings {
  language: 'system' | 'zh' | 'en';
  theme: 'system' | 'light' | 'dark';
  windowMode: WindowMode;
  showInTaskbar: boolean;
  material: WindowMaterial;
  autoLaunch: boolean;
  refreshMinutes: number;
  glass: number;
  display: DisplaySettings;
  alerts: AlertSettings;
  /** optional path to a Chrome / Edge / Brave executable used for browser sign-in */
  browserPath: string;
  /** cards folded to their header */
  collapsed: Record<string, boolean>;
  bounds: { x: number; y: number } | null;
  providers: Record<ProviderId, ProviderSettings>;
}

export type SecretName =
  | 'deepseek.apiKey'
  | 'deepseek.platformToken'
  | 'grok.cookies'
  | 'grok.userAgent';

export interface AppState {
  settings: Settings;
  snapshots: Record<ProviderId, ProviderSnapshot>;
  refreshing: ProviderId[];
  secrets: Record<SecretName, boolean>;
  platform: 'win32' | 'darwin' | 'linux';
  isDark: boolean;
  /** true when the OS provides real behind-window blur (macOS vibrancy, Windows 11 acrylic) */
  nativeBlur: boolean;
  /** the backdrop the OS actually draws behind the window (Windows 11 only) */
  material: 'acrylic' | 'mica' | 'none';
  /** last notifications, newest first (in memory only) */
  alertLog: AlertEvent[];
  notificationsSupported: boolean;
  /** 'keychain' = OS-backed encryption; 'basic_text' = weak Linux fallback; 'none' = unavailable */
  secureBackend: 'keychain' | 'basic_text' | 'none';
  version: string;
  demo: boolean;
  /** provider whose sign-in is currently in progress */
  webLoginOpen: ProviderId | null;
  /** how that sign-in is being done */
  webLoginMethod: LoginMethod | null;
  /** the Chromium browser used for browser sign-in, if one was found */
  browser: { found: boolean; name: string | null; path: string | null };
}

export type LoginMethod = 'browser' | 'embedded';

export interface TestResult {
  ok: boolean;
  message: string;
}

export interface QuotaGlassApi {
  getState(): Promise<AppState>;
  onState(cb: (s: AppState) => void): () => void;
  refresh(id?: ProviderId): Promise<void>;
  saveSettings(patch: Partial<Omit<Settings, 'providers'>>): Promise<void>;
  saveProvider(id: ProviderId, patch: Partial<ProviderSettings>): Promise<void>;
  setSecret(name: SecretName, value: string | null): Promise<void>;
  /** message 'no-browser' means no Chrome / Edge was found */
  webLogin(id: ProviderId, method?: LoginMethod): Promise<TestResult>;
  webFinishLogin(): Promise<void>;
  webCancelLogin(): Promise<void>;
  /** opens the provider's sign-in page in the system default browser (for the paste fallback) */
  openLoginPage(id: ProviderId): Promise<void>;
  /** stores a session pasted from the browser (cookies / token) */
  importSession(id: ProviderId, text: string): Promise<TestResult>;
  webLogout(id: ProviderId): Promise<void>;
  testNotification(): Promise<TestResult>;
  relaunch(): void;
  copy(text: string): Promise<void>;
  resize(height: number): void;
  hide(): void;
  quit(): void;
  openExternal(url: string): void;
}
