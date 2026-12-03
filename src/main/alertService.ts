import { alertBody, alertTitle } from '../shared/alertText';
import { evaluateAlerts, type AlertTrackMap } from '../shared/alerts';
import type { Lang, TFn } from '../shared/i18n';
import type { AlertEvent, AlertSettings, ProviderData, ProviderId } from '../shared/types';

export interface AlertDeps {
  settings(): AlertSettings;
  now(): number;
  load(): AlertTrackMap;
  save(t: AlertTrackMap): void;
  /** show a system notification; returns false when the OS cannot */
  notify(title: string, body: string): boolean;
  lang(): Lang;
  t(): TFn;
  onLog(e: AlertEvent): void;
}

/** Glue between the pure rule evaluation and the OS: persists the de-duplication state and sends the notifications. */
export class AlertService {
  private track: AlertTrackMap;
  constructor(private deps: AlertDeps) {
    this.track = deps.load();
  }

  /** Call with every successful, fresh reading. Returns the events that were sent. */
  evaluate(provider: ProviderId, data: ProviderData): AlertEvent[] {
    const res = evaluateAlerts({ settings: this.deps.settings(), provider, data, track: this.track, now: this.deps.now() });
    this.track = res.track;
    if (res.changed) this.deps.save(this.track);
    for (const e of res.fire) {
      this.deps.notify(alertTitle(this.deps.t(), e), alertBody(this.deps.t(), this.deps.lang(), e));
      this.deps.onLog(e);
    }
    return res.fire;
  }

  /** Sends a sample notification so the user can check that toasts work (Focus Assist, AUMID, ...). */
  test(): { ok: boolean; message: string } {
    const t = this.deps.t();
    const now = this.deps.now();
    const sample: AlertEvent = { key: 'deepseek.topup', provider: 'deepseek', metric: 'topup', direction: 'below', value: 6.2, unit: 'CNY', threshold: 10, at: now, test: true };
    const ok = this.deps.notify(t('alert.test.title'), alertBody(t, this.deps.lang(), sample));
    this.deps.onLog(sample);
    return ok ? { ok: true, message: 'ok' } : { ok: false, message: 'notifications are not supported on this system' };
  }
}
