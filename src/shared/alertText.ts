import { ALERT_DEFS } from './alerts';
import { formatAmount } from './format';
import type { Lang, TFn } from './i18n';
import type { AlertEvent } from './types';

export function alertTitle(t: TFn, e: AlertEvent): string {
  return t('alert.title', { provider: t(`provider.${e.provider}`) });
}

export function alertBody(t: TFn, lang: Lang, e: AlertEvent): string {
  const def = ALERT_DEFS.find((d) => d.key === e.key);
  const label = def ? t(def.label) : e.metric;
  return t(e.direction === 'below' ? 'alert.below' : 'alert.above', {
    label,
    value: formatAmount(e.value, e.unit, lang),
    threshold: formatAmount(e.threshold, e.unit, lang),
  });
}
