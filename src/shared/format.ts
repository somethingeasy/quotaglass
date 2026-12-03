import type { Lang } from '../shared/i18n';
import type { Unit } from '../shared/types';

const locale = (lang: Lang) => (lang === 'zh' ? 'zh-CN' : 'en-US');

export function formatMoney(amount: number, unit: 'CNY' | 'USD', lang: Lang): string {
  const sign = unit === 'CNY' ? '¥' : '$';
  return `${sign}${amount.toLocaleString(locale(lang), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatPercent(p: number, lang: Lang): string {
  const rounded = Math.round(p * 10) / 10;
  const digits = Number.isInteger(rounded) ? 0 : 1;
  return `${rounded.toLocaleString(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

export function formatCount(n: number, lang: Lang, compact = true): string {
  if (compact && Math.abs(n) >= 1_000_000) {
    return new Intl.NumberFormat(locale(lang), { notation: 'compact', maximumFractionDigits: 2 }).format(n);
  }
  return Math.round(n).toLocaleString(locale(lang));
}

export function formatDate(ms: number, lang: Lang, now = Date.now()): string {
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(locale(lang), sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatAmount(amount: number, unit: Unit | undefined, lang: Lang): string {
  switch (unit) {
    case 'CNY':
    case 'USD':
      return formatMoney(amount, unit, lang);
    case 'percent':
      return formatPercent(amount, lang);
    case 'date':
      return formatDate(amount, lang);
    case 'count':
      return formatCount(amount, lang);
    default:
      return amount.toLocaleString(locale(lang));
  }
}

/** Exact text put on the clipboard when a tile is clicked (no compaction). */
export function copyText(amount: number, unit: Unit | undefined, lang: Lang): string {
  if (unit === 'count') return String(Math.round(amount));
  if (unit === 'CNY' || unit === 'USD') return amount.toFixed(2);
  if (unit === 'percent') return `${Math.round(amount * 10) / 10}%`;
  return formatAmount(amount, unit, lang);
}

export function relativeTime(at: number | null, now: number, t: (k: string, p?: Record<string, string | number>) => string): string {
  if (!at) return t('common.never');
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return t('common.justNow');
  if (min < 60) return t('common.minAgo', { n: min });
  return t('common.hourAgo', { n: Math.floor(min / 60) });
}

export function weekdayLabel(ms: number, lang: Lang): string {
  return new Date(ms).toLocaleDateString(locale(lang), { weekday: lang === 'zh' ? 'narrow' : 'short' });
}
