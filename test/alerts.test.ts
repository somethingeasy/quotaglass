import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AlertService } from '../src/main/alertService';
import { ALERT_DEFS, DEFAULT_ALERTS, activeBreaches, evaluateAlerts, normalizeAlerts, readMetric, type AlertTrackMap } from '../src/shared/alerts';
import { alertBody } from '../src/shared/alertText';
import { migrateSettings } from '../src/shared/catalog';
import { makeT } from '../src/shared/i18n';
import type { AlertEvent, AlertSettings, ProviderData } from '../src/shared/types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 2, 6, 0, 0);

const settings = (over: Partial<AlertSettings> = {}, topup?: Partial<AlertSettings['rules'][string]>): AlertSettings => {
  const base = normalizeAlerts(undefined);
  return { ...base, ...over, rules: { ...base.rules, 'deepseek.topup': { ...base.rules['deepseek.topup'], ...topup } } };
};
const dsData = (topup: number, extra: ProviderData['metrics'] = []): ProviderData => ({ metrics: [{ kind: 'value', id: 'topup', label: 'x', amount: topup, unit: 'CNY' }, ...extra], notes: [] });
const grokData = (pct: number): ProviderData => ({ metrics: [{ kind: 'gauge', id: 'weekly', label: 'x', used: pct, total: 100, unit: 'percent' }], notes: [] });

function run(cfg: AlertSettings, steps: { at: number; topup: number }[]) {
  let track: AlertTrackMap = {};
  const fired: number[] = [];
  for (const st of steps) {
    const r = evaluateAlerts({ settings: cfg, provider: 'deepseek', data: dsData(st.topup), track, now: T0 + st.at * MIN });
    track = r.track;
    if (r.fire.length) fired.push(st.at);
  }
  return { fired, track };
}

describe('alert defaults', () => {
  it('ships sensible defaults: DeepSeek balance < 10 CNY and Grok weekly > 80% are on', () => {
    assert.equal(DEFAULT_ALERTS.enabled, true);
    assert.deepEqual(DEFAULT_ALERTS.rules['deepseek.topup'], { enabled: true, threshold: 10 });
    assert.deepEqual(DEFAULT_ALERTS.rules['grok.weekly'], { enabled: true, threshold: 80 });
    assert.equal(DEFAULT_ALERTS.rules['deepseek.cost_today'].enabled, false);
  });
  it('normalises junk: clamps thresholds, falls back for bad values, drops unknown rules', () => {
    const n = normalizeAlerts({ cooldownMinutes: -5, rules: { 'deepseek.topup': { enabled: false, threshold: -3 }, 'grok.weekly': { enabled: true, threshold: 500 }, 'google.x': { enabled: true, threshold: 1 } } as never });
    assert.equal(n.cooldownMinutes, 180);
    assert.deepEqual(n.rules['deepseek.topup'], { enabled: false, threshold: 0 });
    assert.equal(n.rules['grok.weekly'].threshold, 100);
    assert.equal(n.rules['google.x'], undefined);
    assert.equal(Object.keys(n.rules).length, ALERT_DEFS.length);
  });
});

describe('readMetric', () => {
  it('reads value amounts and gauge percentages', () => {
    assert.deepEqual(readMetric(dsData(6.2), 'topup'), { value: 6.2, unit: 'CNY' });
    assert.equal(readMetric(grokData(86), 'weekly')?.value, 86);
    const g: ProviderData = { metrics: [{ kind: 'gauge', id: 'g', label: 'x', used: 25, total: 200, unit: 'count' }], notes: [] };
    assert.equal(readMetric(g, 'g')?.value, 12.5);
  });
  it('ignores metrics without a number', () => {
    const d: ProviderData = { metrics: [{ kind: 'value', id: 'topup', label: 'x', text: 'common.noData' }], notes: [] };
    assert.equal(readMetric(d, 'topup'), undefined);
    assert.equal(readMetric(d, 'missing'), undefined);
    assert.equal(readMetric(null, 'topup'), undefined);
  });
});

describe('activeBreaches (card state)', () => {
  it('flags a low DeepSeek balance and a high Grok weekly usage', () => {
    const cfg = settings();
    assert.equal(activeBreaches(cfg, 'deepseek', dsData(6.2)).length, 1);
    assert.equal(activeBreaches(cfg, 'deepseek', dsData(10)).length, 0, 'threshold itself is not a breach');
    assert.equal(activeBreaches(cfg, 'grok', grokData(86))[0].def.key, 'grok.weekly');
    assert.equal(activeBreaches(cfg, 'grok', grokData(80)).length, 0);
  });
  it('respects the rule and master switches', () => {
    assert.equal(activeBreaches(settings({}, { enabled: false }), 'deepseek', dsData(1)).length, 0);
    assert.equal(activeBreaches(settings({ enabled: false }), 'deepseek', dsData(1)).length, 0);
  });
});

describe('evaluateAlerts', () => {
  const cfg = settings({ cooldownMinutes: 60 });

  it('fires once on crossing and stays quiet while the value stays low', () => {
    const { fired } = run(cfg, [{ at: 0, topup: 12 }, { at: 10, topup: 9 }, { at: 20, topup: 8 }, { at: 30, topup: 7.5 }, { at: 400, topup: 7 }]);
    assert.deepEqual(fired, [10]);
  });

  it('does not fire when the first reading is fine', () => {
    assert.deepEqual(run(cfg, [{ at: 0, topup: 50 }, { at: 10, topup: 40 }]).fired, []);
  });

  it('re-arms after a recovery (top-up) and fires again for the next drop', () => {
    const { fired } = run(cfg, [{ at: 0, topup: 8 }, { at: 10, topup: 100 }, { at: 120, topup: 9 }]);
    assert.deepEqual(fired, [0, 120]);
  });

  it('cool-down: a flapping value inside the window does not notify twice', () => {
    const { fired } = run(cfg, [{ at: 0, topup: 8 }, { at: 5, topup: 15 }, { at: 10, topup: 9 }, { at: 15, topup: 20 }, { at: 70, topup: 9 }]);
    assert.deepEqual(fired, [0, 70]);
  });

  it('a breach suppressed by the cool-down fires once the cool-down has passed (value still low)', () => {
    const { fired } = run(cfg, [{ at: 0, topup: 8 }, { at: 5, topup: 15 }, { at: 10, topup: 9 }, { at: 20, topup: 9 }, { at: 65, topup: 9 }, { at: 75, topup: 9 }]);
    assert.deepEqual(fired, [0, 65]);
  });

  it('hysteresis: hovering just above the threshold does not re-arm', () => {
    const { fired } = run(cfg, [{ at: 0, topup: 9.9 }, { at: 100, topup: 10.1 }, { at: 200, topup: 9.9 }, { at: 300, topup: 10.4 }, { at: 400, topup: 9.9 }]);
    assert.deepEqual(fired, [0]);
    const r = run(cfg, [{ at: 0, topup: 9.9 }, { at: 100, topup: 11 }, { at: 200, topup: 9.9 }]);
    assert.deepEqual(r.fired, [0, 200]);
  });

  it('"above" rules use the mirrored hysteresis (Grok weekly)', () => {
    let track: AlertTrackMap = {};
    const fires: number[] = [];
    [70, 81, 85, 79.5, 76, 83].forEach((pct, i) => {
      const r = evaluateAlerts({ settings: settings({ cooldownMinutes: 1 }), provider: 'grok', data: grokData(pct), track, now: T0 + i * 10 * MIN });
      track = r.track;
      if (r.fire.length) fires.push(i);
    });
    assert.deepEqual(fires, [1, 5]);
  });

  it('changing the threshold starts over (and ignores the cool-down)', () => {
    let track: AlertTrackMap = {};
    let r = evaluateAlerts({ settings: cfg, provider: 'deepseek', data: dsData(8), track, now: T0 });
    track = r.track;
    assert.equal(r.fire.length, 1);
    const raised = settings({ cooldownMinutes: 60 }, { threshold: 20 });
    r = evaluateAlerts({ settings: raised, provider: 'deepseek', data: dsData(8), track, now: T0 + MIN });
    assert.equal(r.fire.length, 1);
    assert.equal(r.fire[0].threshold, 20);
  });

  it('a disabled rule never fires, and re-enabling it while still low notifies', () => {
    let track: AlertTrackMap = {};
    const off = settings({}, { enabled: false });
    let r = evaluateAlerts({ settings: off, provider: 'deepseek', data: dsData(1), track, now: T0 });
    assert.equal(r.fire.length, 0);
    track = r.track;
    r = evaluateAlerts({ settings: settings(), provider: 'deepseek', data: dsData(1), track, now: T0 + MIN });
    assert.equal(r.fire.length, 1);
  });

  it('master switch off silences everything', () => {
    const r = evaluateAlerts({ settings: settings({ enabled: false }), provider: 'deepseek', data: dsData(0.5), track: {}, now: T0 });
    assert.equal(r.fire.length, 0);
  });

  it('readings without the metric leave the state alone', () => {
    const track: AlertTrackMap = { 'deepseek.topup': { triggered: true, lastAt: T0, thr: 10 } };
    const r = evaluateAlerts({ settings: cfg, provider: 'deepseek', data: { metrics: [], notes: [] }, track, now: T0 + 5 * MIN });
    assert.deepEqual(r.track, track);
    assert.equal(r.changed, false);
  });

  it('evaluates only the given provider', () => {
    const r = evaluateAlerts({ settings: cfg, provider: 'deepseek', data: grokData(99), track: {}, now: T0 });
    assert.equal(r.fire.length, 0);
  });
});

describe('AlertService', () => {
  function make(cfg: AlertSettings, initial: AlertTrackMap = {}) {
    const sent: { title: string; body: string }[] = [];
    const log: AlertEvent[] = [];
    let saved: AlertTrackMap = initial;
    let now = T0;
    let supported = true;
    const svc = new AlertService({
      settings: () => cfg,
      now: () => now,
      load: () => saved,
      save: (t) => (saved = t),
      notify: (title, body) => {
        if (supported) sent.push({ title, body });
        return supported;
      },
      lang: () => 'zh',
      t: () => makeT('zh'),
      onLog: (e) => log.push(e),
    });
    return { svc, sent, log, saved: () => saved, advance: (ms: number) => (now += ms), setSupported: (v: boolean) => (supported = v) };
  }

  it('sends a localized notification with the value and threshold', () => {
    const h = make(settings());
    h.svc.evaluate('deepseek', dsData(6.2));
    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0].title, 'QuotaGlass · DeepSeek');
    assert.match(h.sent[0].body, /充值余额/);
    assert.match(h.sent[0].body, /¥6\.20/);
    assert.match(h.sent[0].body, /¥10\.00/);
    assert.equal(h.log.length, 1);
  });

  it('does not repeat on the next refresh, and survives a restart via the persisted state', () => {
    const h = make(settings());
    h.svc.evaluate('deepseek', dsData(6.2));
    h.advance(10 * MIN);
    h.svc.evaluate('deepseek', dsData(6.0));
    assert.equal(h.sent.length, 1);
    const restarted = make(settings(), h.saved());
    restarted.advance(20 * MIN);
    restarted.svc.evaluate('deepseek', dsData(5.9));
    assert.equal(restarted.sent.length, 0);
  });

  it('English text and the Grok percentage wording', () => {
    const e: AlertEvent = { key: 'grok.weekly', provider: 'grok', metric: 'weekly', direction: 'above', value: 86, unit: 'percent', threshold: 80, at: T0 };
    assert.match(alertBody(makeT('en'), 'en', e), /86%.*above the 80%/);
    assert.match(alertBody(makeT('zh'), 'zh', e), /86%.*超过阈值 80%/);
  });

  it('test() sends a sample notification and reports unsupported systems', () => {
    const h = make(settings());
    assert.deepEqual(h.svc.test(), { ok: true, message: 'ok' });
    assert.equal(h.sent.length, 1);
    assert.equal(h.log[0].test, true);
    h.setSupported(false);
    assert.equal(h.svc.test().ok, false);
  });
});

describe('settings migration', () => {
  it('maps the old alwaysOnTop flag and drops Google', () => {
    const m = migrateSettings({
      alwaysOnTop: false,
      providers: { deepseek: { enabled: true, mock: false, options: {} }, google: { enabled: true, mock: true, options: { clientId: 'x' } } } as never,
      display: { layout: 'compact', cardOrder: ['google', 'grok', 'deepseek'] as never, metrics: {} as never },
    });
    assert.equal(m.windowMode, 'normal');
    assert.equal((m as unknown as Record<string, unknown>).alwaysOnTop, undefined);
    assert.equal(m.showInTaskbar, false);
    assert.deepEqual(Object.keys(m.providers).sort(), ['deepseek', 'grok']);
    assert.deepEqual(m.display.cardOrder, ['grok', 'deepseek']);
    assert.equal(m.alerts.rules['deepseek.topup'].threshold, 10);
  });
  it('fresh installs default to on-top, hidden from the taskbar', () => {
    const m = migrateSettings({});
    assert.equal(m.windowMode, 'top');
    assert.equal(m.showInTaskbar, false);
    assert.equal(m.material, 'auto');
  });
  it('keeps valid saved values', () => {
    const m = migrateSettings({ windowMode: 'desktop', showInTaskbar: true, material: 'mica', alerts: { enabled: false, cooldownMinutes: 360, rules: { 'deepseek.topup': { enabled: true, threshold: 25 } } } as never });
    assert.equal(m.windowMode, 'desktop');
    assert.equal(m.showInTaskbar, true);
    assert.equal(m.material, 'mica');
    assert.equal(m.alerts.enabled, false);
    assert.equal(m.alerts.cooldownMinutes, 360);
    assert.equal(m.alerts.rules['deepseek.topup'].threshold, 25);
  });
});
