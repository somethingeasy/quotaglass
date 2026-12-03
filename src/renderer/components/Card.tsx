import { AnimatePresence, motion } from 'framer-motion';
import { useRef, useState } from 'react';
import { alertBody } from '../../shared/alertText';
import { activeBreaches, type Breach } from '../../shared/alerts';
import type { Lang, TFn } from '../../shared/i18n';
import type { AlertSettings, DisplaySettings, GaugeMetric, Metric, MetricPrefs, ProviderData, ProviderId, ProviderSnapshot, SubText, ValueMetric } from '../../shared/types';
import { WEB_PROVIDERS } from '../../shared/types';
import { copyText, formatAmount, formatPercent, relativeTime } from '../format';
import { AnimatedNumber } from './AnimatedNumber';
import { Bars } from './Bars';
import { Gauge, SEG_DOTS, gaugeTone } from './Gauge';
import { IconAlert, IconChevron, IconInfo, IconLogin, IconOffline, IconRefresh, ProviderIcon } from './Icons';

const EASE = [0.22, 1, 0.36, 1] as const;

export function visibleMetrics(data: ProviderData, prefs: MetricPrefs): Metric[] {
  const byId = new Map(data.metrics.map((m) => [m.id, m]));
  return prefs.order.filter((id) => !prefs.hidden.includes(id) && byId.has(id)).map((id) => byId.get(id)!);
}

function subText(sub: SubText | undefined, t: TFn): string | null {
  if (!sub) return null;
  return sub.key ? t(sub.key, sub.params) : (sub.raw ?? null);
}

function gaugeFrac(m: GaugeMetric): number {
  return m.total ? m.used / m.total : 0;
}

function headline(m: Metric | undefined, lang: Lang, t: TFn): string | null {
  if (!m) return null;
  if (m.kind === 'value') {
    if (m.raw) return m.raw;
    if (m.amount !== undefined) return formatAmount(m.amount, m.unit, lang);
    return m.text ? t(m.text, m.params) : null;
  }
  if (m.kind === 'gauge') return m.total ? formatPercent(gaugeFrac(m) * 100, lang) : formatAmount(m.used, m.unit, lang);
  return null;
}

function ValueText({ m, lang, t }: { m: ValueMetric; lang: Lang; t: TFn }) {
  if (m.amount !== undefined) return <AnimatedNumber amount={m.amount} unit={m.unit} lang={lang} className="tile-num" />;
  return <span className="tile-num tile-text">{m.raw ?? (m.text ? t(m.text, m.params) : '—')}</span>;
}

function AlertTag({ b, t }: { b: Breach; t: TFn }) {
  return (
    <motion.span className="alert-tag" initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 20 }}>
      <IconAlert />
      {t(b.def.direction === 'below' ? 'alert.badge.tile.below' : 'alert.badge.tile.above')}
    </motion.span>
  );
}

function Tile({ m, lang, t, compact, alert }: { m: ValueMetric; lang: Lang; t: TFn; compact: boolean; alert?: Breach }) {
  const [copied, setCopied] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copyable = m.amount !== undefined || !!m.raw;
  const doCopy = () => {
    if (!copyable) return;
    const text = m.amount !== undefined ? copyText(m.amount, m.unit, lang) : (m.raw ?? '');
    void window.quotaglass.copy(text);
    setCopied((n) => n + 1);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(0), 1300);
  };
  const sub = subText(m.sub, t);
  return (
    <motion.button
      className={compact ? 'row-metric' : 'tile'}
      data-tone={alert ? 'bad' : m.tone}
      data-alert={!!alert}
      data-copyable={copyable}
      title={copyable ? t('common.copyHint') : undefined}
      onClick={doCopy}
      whileTap={copyable ? { scale: 0.96 } : undefined}
      transition={{ type: 'spring', stiffness: 520, damping: 28 }}
    >
      <span className="tile-label">
        {t(m.label)}
        {alert && <AlertTag b={alert} t={t} />}
      </span>
      <span className="tile-value">
        <motion.span key={copied} initial={copied ? { scale: 1.12 } : false} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
          <ValueText m={m} lang={lang} t={t} />
        </motion.span>
      </span>
      {sub && !compact && <span className="tile-sub">{sub}</span>}
      <AnimatePresence>
        {copied > 0 && (
          <motion.span
            className="copied"
            initial={{ opacity: 0, y: 6, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: EASE }}
          >
            ✓ {t('common.copied')}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

function GaugeBlock({ m, lang, t, compact, busy, alert }: { m: GaugeMetric; lang: Lang; t: TFn; compact: boolean; busy: boolean; alert?: Breach }) {
  const frac = gaugeFrac(m);
  const tone = alert ? 'bad' : gaugeTone(frac);
  const pct = frac * 100;
  const segs = m.segments?.filter((s) => s.value > 0);
  const share = (v: number) => (m.total ? v / m.total : 0);
  const sub = subText(m.sub, t);
  const meta =
    m.unit === 'percent'
      ? t('gauge.percentUsed')
      : m.total
        ? t('gauge.usedOf', { used: formatAmount(m.used, m.unit, lang), total: formatAmount(m.total, m.unit, lang) })
        : t('gauge.usedUnlimited', { used: formatAmount(m.used, m.unit, lang) });
  return (
    <div className={compact ? 'gauge-block compact' : 'gauge-block'} data-tone={tone} data-alert={!!alert}>
      <div className="gauge-top">
        <span className="tile-label">
          {t(m.label)}
          {alert && <AlertTag b={alert} t={t} />}
        </span>
        <span className="gauge-pct">
          {m.total ? <AnimatedNumber amount={pct} unit="percent" lang={lang} className="tile-num" /> : <AnimatedNumber amount={m.used} unit={m.unit} lang={lang} className="tile-num" />}
        </span>
      </div>
      <Gauge frac={frac} segments={segs && segs.length > 1 ? segs.map((s) => share(s.value)) : undefined} tone={tone} thin={compact} busy={busy} />
      <div className="gauge-meta">
        <span>{meta}</span>
        {sub && <span>{sub}</span>}
      </div>
      {m.segments && m.segments.length > 0 && (
        <div className="legend">
          {m.segments.map((s, i) => (
            <span key={s.label}>
              <i style={{ background: SEG_DOTS[i % SEG_DOTS.length] }} />
              {s.label} <b>{formatAmount(s.value, m.unit, lang)}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Metrics({ metrics, lang, t, compact, busy, alerts }: { metrics: Metric[]; lang: Lang; t: TFn; compact: boolean; busy: boolean; alerts: Map<string, Breach> }) {
  if (metrics.length === 0) return <p className="no-metrics">{t('common.noData')}</p>;
  return (
    <div className={compact ? 'metrics compact' : 'metrics'}>
      {metrics.map((m) => {
        if (m.kind === 'value') return <Tile key={m.id} m={m} lang={lang} t={t} compact={compact} alert={alerts.get(m.id)} />;
        if (m.kind === 'gauge') return <GaugeBlock key={m.id} m={m} lang={lang} t={t} compact={compact} busy={busy} alert={alerts.get(m.id)} />;
        return (
          <div key={m.id} className="chart-block">
            <Bars series={m.series} lang={lang} label={t(m.series.label)} />
          </div>
        );
      })}
    </div>
  );
}

export interface CardProps {
  id: ProviderId;
  snap: ProviderSnapshot;
  refreshing: boolean;
  collapsed: boolean;
  now: number;
  lang: Lang;
  t: TFn;
  display: DisplaySettings;
  alertSettings: AlertSettings;
  loginOpen: boolean;
  onToggle: () => void;
  onRefresh: () => void;
  onConfigure: () => void;
  onLogin: () => void;
}

export function Card({ id, snap, refreshing, collapsed, now, lang, t, display, alertSettings, loginOpen, onToggle, onRefresh, onConfigure, onLogin }: CardProps) {
  const [info, setInfo] = useState(false);
  const data = snap.data;
  const compact = display.layout === 'compact';
  const isWeb = WEB_PROVIDERS.includes(id);
  const visible = data ? visibleMetrics(data, display.metrics[id]) : [];
  const hasData = !!data && snap.status !== 'unconfigured';
  const failed = snap.status === 'error' || snap.status === 'offline';
  const needsLogin = isWeb && snap.error?.code === 'auth';
  const sub = data?.account ?? t(`provider.${id}.sub`);
  const showHeadline = collapsed && hasData ? headline(visible[0], lang, t) : null;
  const notes = data?.notes ?? [];
  const breaches = hasData && !failed ? activeBreaches(alertSettings, id, data) : [];
  const breachByMetric = new Map(breaches.map((b) => [b.def.metric, b]));
  const lowest = breaches[0];

  return (
    <div className="card" data-provider={id} data-status={snap.status} data-compact={compact} data-alert={breaches.length > 0}>
      {refreshing && <span className="card-sweep" />}
      <div className="card-head">
        <span className="p-icon">
          <ProviderIcon id={id} />
        </span>
        <div className="p-title">
          <span className="p-name">
            {t(`provider.${id}`)}
            {snap.mock && <em className="mock-tag">{t('common.mock')}</em>}
            {data?.unverified && <em className="mock-tag exp">{t('common.experimental')}</em>}
            {lowest && (
              <motion.em className="badge-tag alert" data-tone="bad" initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 20 }}>
                {t(lowest.def.direction === 'below' ? 'alert.badge.low' : 'alert.badge.high')}
              </motion.em>
            )}
            {data?.badge && (
              <em className="badge-tag" data-tone={data.badge.tone}>
                {data.badge.raw ? data.badge.text : t(data.badge.text)}
              </em>
            )}
          </span>
          <span className="p-sub">
            {sub}
            {hasData && snap.fetchedAt ? ` · ${relativeTime(snap.fetchedAt, now, t)}` : ''}
          </span>
        </div>
        <AnimatePresence initial={false}>
          {showHeadline && (
            <motion.span className="p-headline-val" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {showHeadline}
            </motion.span>
          )}
        </AnimatePresence>
        <div className="card-actions">
          {notes.length > 0 && (
            <button className="icon-btn sm" data-on={info} title={t('common.info')} onClick={() => setInfo((v) => !v)}>
              <IconInfo />
            </button>
          )}
          <button className="icon-btn sm" title={t('common.refresh')} onClick={onRefresh}>
            <motion.span
              style={{ display: 'inline-flex' }}
              animate={{ rotate: refreshing ? 360 : 0 }}
              transition={refreshing ? { repeat: Infinity, duration: 0.9, ease: 'linear' } : { duration: 0.35 }}
            >
              <IconRefresh />
            </motion.span>
          </button>
          <button className="icon-btn sm" title={t('common.collapse')} onClick={onToggle}>
            <motion.span style={{ display: 'inline-flex' }} animate={{ rotate: collapsed ? -90 : 0 }} transition={{ duration: 0.25, ease: EASE }}>
              <IconChevron />
            </motion.span>
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {info && !collapsed && (
          <motion.div className="info-panel" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.28, ease: EASE }}>
            <div className="info-inner">
              {notes.map((n) => (
                <p key={n.key} data-tone={n.tone}>
                  {t(n.key, n.params)}
                </p>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div className="card-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.32, ease: EASE }}>
            <div className="card-body-inner">
              {snap.status === 'unconfigured' && !data && (
                <div className="state-body">
                  <p>{t(`status.unconfigured.desc.${id}`)}</p>
                  <div className="state-actions">
                    {isWeb && (
                      <button className="chip-btn primary" disabled={loginOpen} onClick={onLogin}>
                        <IconLogin />
                        {loginOpen ? t('status.loggingIn') : t('common.login')}
                      </button>
                    )}
                    <button className="chip-btn" onClick={onConfigure}>
                      {t('status.configure')}
                    </button>
                  </div>
                </div>
              )}

              {failed && !data && (
                <div className="state-body">
                  <span className="pill" data-kind={snap.status}>
                    {snap.status === 'offline' ? <IconOffline /> : <IconAlert />}
                    {t(snap.status === 'offline' ? 'status.offline' : 'status.error')}
                  </span>
                  <p>{t(`err.${snap.error?.code ?? 'unknown'}`)}</p>
                  {snap.error?.message && <p className="err-detail">{snap.error.message}</p>}
                  <div className="state-actions">
                    {needsLogin ? (
                      <button className="chip-btn primary" disabled={loginOpen} onClick={onLogin}>
                        <IconLogin />
                        {loginOpen ? t('status.loggingIn') : t('common.relogin')}
                      </button>
                    ) : (
                      <button className="chip-btn primary" onClick={onRefresh}>
                        {t('status.retry')}
                      </button>
                    )}
                    <button className="chip-btn" onClick={onConfigure}>
                      {t('status.configure')}
                    </button>
                  </div>
                </div>
              )}

              {hasData && data && (
                <div className="data-body" data-stale={snap.stale}>
                  {failed && (
                    <div className="banner">
                      {snap.status === 'offline' ? <IconOffline /> : <IconAlert />}
                      <span>
                        {t(`err.${snap.error?.code ?? 'unknown'}`)} {t('common.stale')}
                        {needsLogin && (
                          <button className="link-btn" onClick={onLogin}>
                            {t('common.relogin')}
                          </button>
                        )}
                      </span>
                    </div>
                  )}
                  {breaches.map((b) => (
                    <motion.div key={b.def.key} className="banner alert-banner" data-tone="bad" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: EASE }}>
                      <IconAlert />
                      <span>{alertBody(t, lang, { key: b.def.key, provider: id, metric: b.def.metric, direction: b.def.direction, value: b.value, unit: b.unit, threshold: b.threshold, at: now })}</span>
                    </motion.div>
                  ))}
                  {data.hint && (
                    <div className="banner" data-tone={data.hint.tone}>
                      <IconAlert />
                      <span>
                        {t(data.hint.key)}
                        {data.hint.action === 'login' && (
                          <button className="link-btn" disabled={loginOpen} onClick={onLogin}>
                            {loginOpen ? t('status.loggingIn') : t(data.hint.key === 'hint.relogin' ? 'hint.action.relogin' : 'hint.action.login')}
                          </button>
                        )}
                      </span>
                    </div>
                  )}
                  <Metrics metrics={visible} lang={lang} t={t} compact={compact} busy={refreshing} alerts={breachByMetric} />
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
