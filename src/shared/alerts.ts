import type { AlertEvent, AlertRuleSettings, AlertSettings, ProviderData, ProviderId, Unit } from './types';

export type Direction = 'below' | 'above';

export interface AlertDef {
  /** `<provider>.<metric id>`; also the key in `AlertSettings.rules` */
  key: string;
  provider: ProviderId;
  metric: string;
  direction: Direction;
  /** unit of the threshold as typed in the settings page */
  unit: Unit;
  /** i18n key of the metric label */
  label: string;
  default: AlertRuleSettings;
  min: number;
  max: number;
  step: number;
}

export const ALERT_DEFS: AlertDef[] = [
  { key: 'deepseek.topup', provider: 'deepseek', metric: 'topup', direction: 'below', unit: 'CNY', label: 'metric.deepseek.topup', default: { enabled: true, threshold: 10 }, min: 0, max: 10000, step: 1 },
  { key: 'deepseek.cost_today', provider: 'deepseek', metric: 'cost_today', direction: 'above', unit: 'CNY', label: 'metric.deepseek.costToday', default: { enabled: false, threshold: 50 }, min: 0, max: 10000, step: 5 },
  { key: 'deepseek.requests_today', provider: 'deepseek', metric: 'requests_today', direction: 'above', unit: 'count', label: 'metric.deepseek.requestsToday', default: { enabled: false, threshold: 2000 }, min: 0, max: 10_000_000, step: 100 },
  { key: 'deepseek.cache_hit', provider: 'deepseek', metric: 'cache_hit', direction: 'below', unit: 'percent', label: 'metric.deepseek.cacheHit', default: { enabled: false, threshold: 60 }, min: 0, max: 100, step: 5 },
  { key: 'grok.weekly', provider: 'grok', metric: 'weekly', direction: 'above', unit: 'percent', label: 'metric.grok.weekly', default: { enabled: true, threshold: 80 }, min: 1, max: 100, step: 5 },
];

export const COOLDOWN_CHOICES = [60, 180, 360, 1440];

export const DEFAULT_ALERTS: AlertSettings = {
  enabled: true,
  cooldownMinutes: 180,
  rules: Object.fromEntries(ALERT_DEFS.map((d) => [d.key, { ...d.default }])),
};

export const defsFor = (id: ProviderId) => ALERT_DEFS.filter((d) => d.provider === id);

export function normalizeAlerts(saved: Partial<AlertSettings> | undefined): AlertSettings {
  const rules: Record<string, AlertRuleSettings> = {};
  for (const d of ALERT_DEFS) {
    const r = saved?.rules?.[d.key];
    const threshold = typeof r?.threshold === 'number' && Number.isFinite(r.threshold) ? Math.min(d.max, Math.max(d.min, r.threshold)) : d.default.threshold;
    rules[d.key] = { enabled: typeof r?.enabled === 'boolean' ? r.enabled : d.default.enabled, threshold };
  }
  const cd = saved?.cooldownMinutes;
  return {
    enabled: saved?.enabled ?? true,
    cooldownMinutes: typeof cd === 'number' && cd >= 1 && cd <= 7 * 1440 ? Math.round(cd) : DEFAULT_ALERTS.cooldownMinutes,
    rules,
  };
}

export interface Reading {
  value: number;
  unit: Unit | undefined;
}

/** The number an alert compares against; gauges report their used share in percent. */
export function readMetric(data: ProviderData | null | undefined, metricId: string): Reading | undefined {
  const m = data?.metrics.find((x) => x.id === metricId);
  if (!m) return undefined;
  if (m.kind === 'value') return m.amount !== undefined && Number.isFinite(m.amount) ? { value: m.amount, unit: m.unit } : undefined;
  if (m.kind === 'gauge') {
    if (m.unit === 'percent') return Number.isFinite(m.used) ? { value: m.used, unit: 'percent' } : undefined;
    return m.total ? { value: (m.used / m.total) * 100, unit: 'percent' } : undefined;
  }
  return undefined;
}

export function breached(direction: Direction, value: number, threshold: number): boolean {
  return direction === 'below' ? value < threshold : value > threshold;
}

/** The value has to move this far past the threshold before an alert re-arms, so a reading hovering on the line does not flap. */
export function hysteresis(def: AlertDef, threshold: number): number {
  return Math.max(Math.abs(threshold) * 0.02, def.step / 2);
}

export interface Breach {
  def: AlertDef;
  value: number;
  unit: Unit | undefined;
  threshold: number;
}

/** Rules that are currently in breach; drives the red card state (ignores cooldown / de-duplication). */
export function activeBreaches(settings: AlertSettings, provider: ProviderId, data: ProviderData | null | undefined): Breach[] {
  if (!settings.enabled || !data) return [];
  const out: Breach[] = [];
  for (const def of defsFor(provider)) {
    const rule = settings.rules[def.key];
    if (!rule?.enabled) continue;
    const r = readMetric(data, def.metric);
    if (r && breached(def.direction, r.value, rule.threshold)) out.push({ def, value: r.value, unit: r.unit ?? def.unit, threshold: rule.threshold });
  }
  return out;
}

export interface AlertTrack {
  /** a notification was sent for the current breach and the value has not recovered since */
  triggered: boolean;
  /** when the last notification went out */
  lastAt: number;
  /** threshold the track was armed with; a changed threshold starts over */
  thr: number;
}
export type AlertTrackMap = Record<string, AlertTrack>;

export interface EvaluateInput {
  settings: AlertSettings;
  provider: ProviderId;
  data: ProviderData;
  track: AlertTrackMap;
  now: number;
}

export interface EvaluateResult {
  fire: AlertEvent[];
  track: AlertTrackMap;
  changed: boolean;
}

/**
 * Decides which notifications to send for one fresh reading.
 *  - fires once when a reading crosses its threshold;
 *  - stays quiet while the reading remains past the threshold;
 *  - re-arms when the reading recovers (past the threshold by the hysteresis margin);
 *  - never fires twice for the same rule within the cool-down, even if the value flaps;
 *  - a changed threshold or a re-enabled rule starts over.
 */
export function evaluateAlerts({ settings, provider, data, track, now }: EvaluateInput): EvaluateResult {
  const next: AlertTrackMap = { ...track };
  const fire: AlertEvent[] = [];
  let changed = false;
  const cooldownMs = settings.cooldownMinutes * 60_000;

  for (const def of defsFor(provider)) {
    const rule = settings.rules[def.key];
    const prev = track[def.key];
    const active = settings.enabled && !!rule?.enabled;
    if (!active) {
      if (prev?.triggered) {
        next[def.key] = { ...prev, triggered: false };
        changed = true;
      }
      continue;
    }
    const r = readMetric(data, def.metric);
    if (!r) continue;
    let t: AlertTrack = prev ?? { triggered: false, lastAt: 0, thr: rule.threshold };
    if (t.thr !== rule.threshold) {
      t = { triggered: false, lastAt: 0, thr: rule.threshold };
      changed = true;
    }
    const isBreached = breached(def.direction, r.value, rule.threshold);
    if (isBreached) {
      if (!t.triggered && now - t.lastAt >= cooldownMs) {
        t = { ...t, triggered: true, lastAt: now };
        fire.push({ key: def.key, provider, metric: def.metric, direction: def.direction, value: r.value, unit: r.unit ?? def.unit, threshold: rule.threshold, at: now });
        changed = true;
      }
    } else if (t.triggered) {
      const h = hysteresis(def, rule.threshold);
      const recovered = def.direction === 'below' ? r.value >= rule.threshold + h : r.value <= rule.threshold - h;
      if (recovered) {
        t = { ...t, triggered: false };
        changed = true;
      }
    }
    if (!prev || prev.triggered !== t.triggered || prev.lastAt !== t.lastAt || prev.thr !== t.thr) {
      next[def.key] = t;
      changed = true;
    }
  }
  return { fire, track: next, changed };
}
