import type { DisplaySettings, MetricPrefs, ProviderId, ProviderSettings, Settings } from './types';
import { DEFAULT_ALERTS, normalizeAlerts } from './alerts';
import { PROVIDER_IDS } from './types';

export interface CatalogEntry {
  id: string;
  /** i18n key */
  label: string;
  defaultHidden?: boolean;
}

/** Every metric a provider can show, in default order. The settings page lists exactly these. */
export const METRIC_CATALOG: Record<ProviderId, CatalogEntry[]> = {
  deepseek: [
    { id: 'topup', label: 'metric.deepseek.topup' },
    { id: 'cost_total', label: 'metric.deepseek.costTotal' },
    { id: 'cost_today', label: 'metric.deepseek.costToday' },
    { id: 'requests_today', label: 'metric.deepseek.requestsToday' },
    { id: 'tokens_today', label: 'metric.deepseek.tokensToday' },
    { id: 'cache_hit', label: 'metric.deepseek.cacheHit' },
    { id: 'granted', label: 'metric.deepseek.granted', defaultHidden: true },
    { id: 'balance_total', label: 'metric.deepseek.balanceTotal', defaultHidden: true },
    { id: 'trend', label: 'metric.deepseek.trend', defaultHidden: true },
  ],
  grok: [
    { id: 'plan', label: 'metric.grok.plan' },
    { id: 'weekly', label: 'metric.grok.weekly' },
    { id: 'reset', label: 'metric.grok.reset' },
    { id: 'planEnd', label: 'metric.grok.planEnd' },
  ],
};

export function defaultMetricPrefs(id: ProviderId): MetricPrefs {
  return {
    order: METRIC_CATALOG[id].map((m) => m.id),
    hidden: METRIC_CATALOG[id].filter((m) => m.defaultHidden).map((m) => m.id),
  };
}

export function defaultDisplay(): DisplaySettings {
  return {
    layout: 'standard',
    cardOrder: [...PROVIDER_IDS],
    metrics: Object.fromEntries(PROVIDER_IDS.map((id) => [id, defaultMetricPrefs(id)])) as DisplaySettings['metrics'],
  };
}

/** Saved prefs may predate a catalog change: drop unknown ids, append new ones. */
export function normalizePrefs(id: ProviderId, saved: Partial<MetricPrefs> | undefined): MetricPrefs {
  const known = METRIC_CATALOG[id];
  const ids = new Set(known.map((m) => m.id));
  const def = defaultMetricPrefs(id);
  if (!saved) return def;
  const order = (saved.order ?? []).filter((m) => ids.has(m));
  const seen = new Set(order);
  const added = known.filter((m) => !seen.has(m.id));
  return {
    order: [...order, ...added.map((m) => m.id)],
    hidden: [...(saved.hidden ?? []).filter((m) => ids.has(m)), ...added.filter((m) => m.defaultHidden).map((m) => m.id)],
  };
}

export function normalizeDisplay(saved: Partial<DisplaySettings> | undefined): DisplaySettings {
  const base = defaultDisplay();
  if (!saved) return base;
  const cardOrder = (saved.cardOrder ?? []).filter((id): id is ProviderId => PROVIDER_IDS.includes(id));
  for (const id of PROVIDER_IDS) if (!cardOrder.includes(id)) cardOrder.push(id);
  return {
    layout: saved.layout === 'compact' ? 'compact' : 'standard',
    cardOrder,
    metrics: Object.fromEntries(PROVIDER_IDS.map((id) => [id, normalizePrefs(id, saved.metrics?.[id])])) as DisplaySettings['metrics'],
  };
}

export const DEFAULT_PROVIDER_SETTINGS: Record<ProviderId, ProviderSettings> = {
  deepseek: { enabled: true, mock: false, options: {} },
  grok: { enabled: true, mock: false, options: {} },
};

export const DEFAULT_SETTINGS: Settings = {
  language: 'system',
  theme: 'system',
  windowMode: 'top',
  showInTaskbar: false,
  material: 'auto',
  autoLaunch: false,
  refreshMinutes: 120,
  glass: 55,
  display: defaultDisplay(),
  alerts: DEFAULT_ALERTS,
  browserPath: '',
  collapsed: {},
  bounds: null,
  providers: DEFAULT_PROVIDER_SETTINGS,
};

export type LegacySettings = Partial<Settings> & { alwaysOnTop?: boolean };

/** Settings written by older versions: renames, new fields, dropped providers. */
export function migrateSettings(saved: LegacySettings): Settings {
  const mode = saved.windowMode === 'top' || saved.windowMode === 'normal' || saved.windowMode === 'desktop' ? saved.windowMode : saved.alwaysOnTop === false ? 'normal' : 'top';
  const material = saved.material === 'acrylic' || saved.material === 'mica' || saved.material === 'none' ? saved.material : 'auto';
  const merged: Settings = {
    ...DEFAULT_SETTINGS,
    ...saved,
    windowMode: mode,
    material,
    showInTaskbar: saved.showInTaskbar === true,
    providers: { ...DEFAULT_SETTINGS.providers },
    display: normalizeDisplay(saved.display),
    alerts: normalizeAlerts(saved.alerts),
    browserPath: typeof saved.browserPath === 'string' ? saved.browserPath.trim() : '',
    collapsed: saved.collapsed ?? {},
  };
  delete (merged as LegacySettings).alwaysOnTop;
  for (const id of PROVIDER_IDS) {
    merged.providers[id] = { ...DEFAULT_SETTINGS.providers[id], ...(saved.providers?.[id] ?? {}) };
  }
  return merged;
}

