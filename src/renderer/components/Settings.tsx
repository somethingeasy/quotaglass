import { AnimatePresence, Reorder, motion, useDragControls } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { COOLDOWN_CHOICES, defsFor, type AlertDef } from '../../shared/alerts';
import { alertBody } from '../../shared/alertText';
import { METRIC_CATALOG } from '../../shared/catalog';
import type { Lang, TFn } from '../../shared/i18n';
import { PROVIDER_IDS, type AlertSettings, type AppState, type DisplaySettings, type LoginMethod, type MockScenario, type ProviderId, type ProviderSettings, type WindowMaterial, type WindowMode } from '../../shared/types';
import { detectSession } from '../../shared/sessionImport';
import { Field, Segmented, SecretInput, TextOption, Toggle } from './Controls';
import { IconAlert, IconChevron, IconGrip, IconLogin, ProviderIcon } from './Icons';

const api = () => window.quotaglass;

function Block({ title, right, children, id }: { title: ReactNode; right?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="s-block" id={id}>
      <div className="s-block-head">
        <h3>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="s-line">
      <span>{label}</span>
      {children}
    </div>
  );
}

/* ---------------- display & layout ---------------- */

function MetricRow({ providerId, metricId, label, hidden, onToggle, onDragEnd }: { providerId: ProviderId; metricId: string; label: string; hidden: boolean; onToggle: () => void; onDragEnd: () => void }) {
  const controls = useDragControls();
  return (
    <Reorder.Item value={metricId} dragListener={false} dragControls={controls} className="reorder-row metric" data-hidden={hidden} onDragEnd={onDragEnd} key={`${providerId}.${metricId}`}>
      <span className="grip" onPointerDown={(e) => controls.start(e)}>
        <IconGrip />
      </span>
      <span className="reorder-label">{label}</span>
      <Toggle on={!hidden} onChange={onToggle} label={label} />
    </Reorder.Item>
  );
}

function ProviderRow({ id, state, t, save, onCommit }: { id: ProviderId; state: AppState; t: TFn; save: (d: DisplaySettings) => void; onCommit: () => void }) {
  const controls = useDragControls();
  const [open, setOpen] = useState(false);
  const display = state.settings.display;
  const prefs = display.metrics[id];
  const [order, setOrder] = useState(prefs.order);
  const orderRef = useRef(order);
  orderRef.current = order;
  useEffect(() => setOrder(prefs.order), [prefs.order.join('|')]);
  const labels = Object.fromEntries(METRIC_CATALOG[id].map((m) => [m.id, m.label]));
  const commit = (patch: Partial<DisplaySettings['metrics'][ProviderId]>) =>
    save({ ...display, metrics: { ...display.metrics, [id]: { ...prefs, order: orderRef.current, ...patch } } });
  const enabled = state.settings.providers[id].enabled;

  return (
    <Reorder.Item value={id} dragListener={false} dragControls={controls} className="reorder-row provider" data-hidden={!enabled} onDragEnd={onCommit}>
      <div className="reorder-main">
        <span className="grip" onPointerDown={(e) => controls.start(e)}>
          <IconGrip />
        </span>
        <span className="mini-icon" data-provider={id}>
          <ProviderIcon id={id} />
        </span>
        <button className="reorder-label as-btn" onClick={() => setOpen((v) => !v)} title={t('settings.display.expand')}>
          {t(`provider.${id}`)}
          <motion.span animate={{ rotate: open ? 180 : 0 }} style={{ display: 'inline-flex', marginLeft: 4 }}>
            <IconChevron />
          </motion.span>
        </button>
        <Toggle on={enabled} onChange={(v) => void api().saveProvider(id, { enabled: v })} label={t('settings.enabled')} />
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.26 }} style={{ overflow: 'hidden' }}>
            <Reorder.Group axis="y" values={order} onReorder={setOrder} className="reorder-group inner">
              {order.map((mid) => (
                <MetricRow
                  key={mid}
                  providerId={id}
                  metricId={mid}
                  label={t(labels[mid] ?? mid)}
                  hidden={prefs.hidden.includes(mid)}
                  onToggle={() => commit({ hidden: prefs.hidden.includes(mid) ? prefs.hidden.filter((h) => h !== mid) : [...prefs.hidden, mid] })}
                  onDragEnd={() => commit({})}
                />
              ))}
            </Reorder.Group>
          </motion.div>
        )}
      </AnimatePresence>
    </Reorder.Item>
  );
}

function DisplaySection({ state, t }: { state: AppState; t: TFn }) {
  const display = state.settings.display;
  const [order, setOrder] = useState(display.cardOrder);
  const orderRef = useRef(order);
  orderRef.current = order;
  useEffect(() => setOrder(display.cardOrder), [display.cardOrder.join('|')]);
  const save = (d: DisplaySettings) => void api().saveSettings({ display: d });
  return (
    <Block title={t('settings.display')} id="sec-display">
      <Line label={t('settings.layout')}>
        <Segmented value={display.layout} options={[{ v: 'standard', label: t('settings.layout.standard') }, { v: 'compact', label: t('settings.layout.compact') }]} onChange={(layout) => save({ ...display, layout })} />
      </Line>
      <p className="field-hint">{t('settings.display.hint')}</p>
      <Reorder.Group axis="y" values={order} onReorder={setOrder} className="reorder-group">
        {order.map((id) => (
          <ProviderRow key={id} id={id} state={state} t={t} save={save} onCommit={() => save({ ...display, cardOrder: orderRef.current })} />
        ))}
      </Reorder.Group>
    </Block>
  );
}

/* ---------------- connections ---------------- */

function MockBlock({ id, ps, t }: { id: ProviderId; ps: ProviderSettings; t: TFn }) {
  const scenarios: MockScenario[] = ['ok', 'low', 'error', 'offline', 'unconfigured'];
  return (
    <>
      <Line label={t('settings.mock')}>
        <Toggle on={ps.mock} onChange={(mock) => void api().saveProvider(id, { mock })} label={t('settings.mock')} />
      </Line>
      {ps.mock && (
        <Line label={t('settings.mockScenario')}>
          <Segmented
            value={(ps.options.mockScenario as MockScenario) || 'ok'}
            options={scenarios.map((s) => ({ v: s, label: t(`settings.mockScenario.${s}`) }))}
            onChange={(s) => void api().saveProvider(id, { options: { mockScenario: s } })}
          />
        </Line>
      )}
    </>
  );
}

function WebLogin({ id, state, t, title, help, extra }: { id: 'deepseek' | 'grok'; state: AppState; t: TFn; title: string; help: string; extra?: string }) {
  const secret = id === 'deepseek' ? 'deepseek.platformToken' : 'grok.cookies';
  const signedIn = state.secrets[secret];
  const snap = state.snapshots[id];
  const expired = signedIn && (snap.error?.code === 'auth' || snap.data?.hint?.key === 'hint.relogin');
  const open = state.webLoginOpen === id;
  const busyElsewhere = state.webLoginOpen !== null && !open;
  const browser = state.browser;
  const [failed, setFailed] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const [imported, setImported] = useState(false);
  const detected = paste.trim() ? detectSession(id, paste) : null;

  const explain = (message: string) => {
    if (message === 'cancelled') return null;
    const m = /^start-failed: ?(.*)$/.exec(message);
    if (m) return t('settings.web.err.start-failed', { msg: m[1] });
    const key = `settings.web.err.${message}`;
    const text = t(key);
    return text === key ? message : text;
  };
  const login = async (method: LoginMethod) => {
    setFailed(null);
    const r = await api().webLogin(id, method);
    if (!r.ok && r.message) setFailed(explain(r.message));
  };
  const doImport = async () => {
    setFailed(null);
    const r = await api().importSession(id, paste);
    if (r.ok) {
      setPaste('');
      setImported(true);
    } else setFailed(t(r.message));
  };
  const kind = expired ? 'bad' : signedIn || open ? 'ok' : undefined;
  const statusKey = open ? 'settings.web.status.progress' : expired ? 'settings.web.status.expired' : signedIn ? 'settings.web.status.in' : 'settings.web.status.out';
  const name = browser.name ?? 'Edge / Chrome';
  const pasteFirst = id === 'grok';
  const pasteBlock = (
    <>
      <b className="web-alt-title">{t(pasteFirst ? 'settings.web.alt.paste.recommended' : 'settings.web.alt.paste')}</b>
      <p className="field-hint pre">{t(`settings.web.alt.guide.${id}`)}</p>
      <div className="state-actions">
        <button className="chip-btn" onClick={() => void api().openLoginPage(id)}>
          {t('settings.web.alt.openPage')}
        </button>
      </div>
      <textarea
        className="input paste-box"
        value={paste}
        spellCheck={false}
        placeholder={t(pasteFirst ? 'settings.web.alt.placeholder.grok' : 'settings.web.alt.placeholder')}
        onChange={(e) => {
          setPaste(e.target.value);
          setImported(false);
        }}
      />
      {detected && detected.key !== 'import.err.empty' && (
        <p className="field-hint" data-kind={detected.ok ? 'ok' : 'bad'}>
          {t(detected.key, { n: detected.count ?? 0, tail: detected.tail ?? '', clearance: detected.hasClearance ? t('import.clearance') : '' })}
        </p>
      )}
      <div className="state-actions">
        <button className="chip-btn primary" disabled={!detected?.ok} onClick={() => void doImport()}>
          {t('settings.web.alt.import')}
        </button>
      </div>
    </>
  );
  return (
    <div className="web-login">
      <div className="web-login-head">
        <b>{title}</b>
        <span className="status-line" data-kind={open ? 'busy' : kind}>
          <i />
          {t(statusKey)}
        </span>
      </div>
      <p className="field-hint">{help}</p>
      {extra && <p className="field-hint">{extra}</p>}
      {pasteFirst && <div className="web-alt-body">{pasteBlock}</div>}
      {pasteFirst && <b className="web-alt-title">{t('settings.web.cdp.title')}</b>}
      {pasteFirst && <p className="field-hint">{t('settings.web.cdp.note')}</p>}
      {!browser.found && <p className="field-hint warn">{t('settings.web.noBrowser')}</p>}
      {browser.found && !open && <p className="field-hint">{t('settings.web.using', { name })}</p>}
      {open && state.webLoginMethod === 'browser' && <p className="field-hint">{t('settings.web.progress', { name })}</p>}
      <div className="state-actions">
        {open ? (
          <>
            <button className="chip-btn primary" onClick={() => void api().webFinishLogin()}>
              {t('settings.web.finish')}
            </button>
            <button className="chip-btn" onClick={() => void api().webCancelLogin()}>
              {t('settings.web.cancel')}
            </button>
          </>
        ) : (
          <>
            <button className={pasteFirst ? 'chip-btn' : 'chip-btn primary'} disabled={!browser.found || busyElsewhere} onClick={() => void login('browser')}>
              <IconLogin />
              {t(signedIn ? 'settings.web.relogin' : 'settings.web.login')}
            </button>
            {signedIn && (
              <button className="chip-btn" onClick={() => void api().webLogout(id)}>
                {t('settings.web.logout')}
              </button>
            )}
          </>
        )}
      </div>
      {failed && <p className="field-hint bad">{t('settings.web.failed', { msg: failed })}</p>}
      {imported && !failed && !expired && <p className="field-hint" data-kind="ok">{t('settings.web.imported')}</p>}

      <details className="web-alt" open={(!pasteFirst && !browser.found) || undefined}>
        <summary>{t('settings.web.alt')}</summary>
        <div className="web-alt-body">
          {!pasteFirst && pasteBlock}
          <b className="web-alt-title">{t('settings.web.alt.embedded')}</b>
          <p className="field-hint warn">{t('settings.web.alt.embedded.warn')}</p>
          <div className="state-actions">
            <button className="chip-btn" disabled={open || busyElsewhere} onClick={() => void login('embedded')}>
              {t('settings.web.alt.embedded')}
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}

function BrowserLine({ state, t }: { state: AppState; t: TFn }) {
  return (
    <Field label={t('settings.web.browserPath')} hint={state.browser.found ? `${t('settings.web.browserFound', { name: state.browser.name ?? '' })} · ${t('settings.web.browserPath.hint')}` : t('settings.web.browserPath.hint')}>
      <TextOption value={state.settings.browserPath} placeholder={state.browser.path ?? 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'} onCommit={(browserPath) => void api().saveSettings({ browserPath })} />
    </Field>
  );
}

/* ---------------- window (Windows-first) ---------------- */

function WindowControls({ state, t }: { state: AppState; t: TFn }) {
  const s = state.settings;
  const set = (patch: Partial<typeof s>) => void api().saveSettings(patch);
  const win = state.platform === 'win32' || state.demo;
  const [materialChanged, setMaterialChanged] = useState(false);
  const modes: WindowMode[] = win ? ['top', 'normal', 'desktop'] : ['top', 'normal'];
  const materials: WindowMaterial[] = ['auto', 'acrylic', 'mica', 'none'];
  return (
    <>
      <Line label={t('settings.windowMode')}>
        <Segmented value={s.windowMode} options={modes.map((m) => ({ v: m, label: t(`settings.mode.${m}`) }))} onChange={(windowMode) => set({ windowMode })} />
      </Line>
      {win && <p className="field-hint">{t('settings.mode.hint')}</p>}
      <Line label={t('settings.taskbar')}>
        <Toggle on={s.showInTaskbar} onChange={(showInTaskbar) => set({ showInTaskbar })} label={t('settings.taskbar')} />
      </Line>
      {win && (
        <>
          <Line label={t('settings.material')}>
            <Segmented
              value={s.material}
              options={materials.map((m) => ({ v: m, label: t(`settings.material.${m}`) }))}
              onChange={(material) => {
                setMaterialChanged(true);
                set({ material });
              }}
            />
          </Line>
          <p className="field-hint">
            {t('settings.material.hint')} {state.platform === 'win32' && t('settings.material.active', { m: t(`settings.material.${state.material}`) })}
          </p>
          {materialChanged && state.platform === 'win32' && (
            <div className="state-actions">
              <button className="chip-btn primary" onClick={() => api().relaunch()}>
                {t('settings.material.restart')}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

/* ---------------- low-quota alerts ---------------- */

function ThresholdInput({ def, value, disabled, onCommit, t }: { def: AlertDef; value: number; disabled: boolean; onCommit: (v: number) => void; t: TFn }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text.replace(',', '.'));
    if (!Number.isFinite(n) || text.trim() === '') return setText(String(value));
    const v = Math.min(def.max, Math.max(def.min, n));
    setText(String(v));
    if (v !== value) onCommit(v);
  };
  return (
    <span className="thr">
      <input
        inputMode="decimal"
        value={text}
        disabled={disabled}
        aria-label={t(def.label)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <span>{t(`unit.${def.unit}`)}</span>
    </span>
  );
}

function AlertsSection({ state, t, lang }: { state: AppState; t: TFn; lang: Lang }) {
  const alerts = state.settings.alerts;
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const save = (next: AlertSettings) => void api().saveSettings({ alerts: next });
  const setRule = (key: string, patch: Partial<AlertSettings['rules'][string]>) => save({ ...alerts, rules: { ...alerts.rules, [key]: { ...alerts.rules[key], ...patch } } });
  const test = async () => {
    const r = await api().testNotification();
    setResult(r.ok ? { ok: true, text: t('settings.alerts.test.ok') } : { ok: false, text: t('settings.alerts.test.fail', { msg: r.message }) });
  };
  const time = (ms: number) => new Date(ms).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
  return (
    <Block title={<span className="block-title"><IconAlert />{t('settings.alerts')}</span>} id="sec-alerts" right={<Toggle on={alerts.enabled} onChange={(enabled) => save({ ...alerts, enabled })} label={t('settings.alerts.enabled')} />}>
      <p className="field-hint">{t('settings.alerts.hint')}</p>
      {PROVIDER_IDS.filter((id) => defsFor(id).length > 0).map((id) => (
        <div className="alert-group" key={id}>
          <h4>{t(`provider.${id}`)}</h4>
          {defsFor(id).map((def) => {
            const rule = alerts.rules[def.key];
            return (
              <div className="alert-rule" key={def.key} data-off={!rule.enabled || !alerts.enabled}>
                <Toggle on={rule.enabled} onChange={(enabled) => setRule(def.key, { enabled })} label={t(def.label)} />
                <span className="alert-rule-label">
                  {t(def.label)}
                  <small>{t(def.direction === 'below' ? 'settings.alerts.below' : 'settings.alerts.above')}</small>
                </span>
                <ThresholdInput def={def} value={rule.threshold} disabled={!rule.enabled} onCommit={(threshold) => setRule(def.key, { threshold })} t={t} />
              </div>
            );
          })}
        </div>
      ))}
      <Line label={t('settings.alerts.cooldown')}>
        <Segmented
          value={String(alerts.cooldownMinutes)}
          options={[...new Set([...COOLDOWN_CHOICES, alerts.cooldownMinutes])].sort((a, b) => a - b).map((m) => ({ v: String(m), label: t('settings.alerts.cooldown.h', { n: Math.round((m / 60) * 10) / 10 }) }))}
          onChange={(m) => save({ ...alerts, cooldownMinutes: Number(m) })}
        />
      </Line>
      <div className="state-actions">
        <button className="chip-btn primary" onClick={() => void test()}>
          <IconAlert />
          {t('settings.alerts.test')}
        </button>
        {!state.notificationsSupported && <span className="field-hint bad">{t('settings.alerts.test.fail', { msg: 'Notification API' })}</span>}
      </div>
      {result && <p className={result.ok ? 'field-hint test-result' : 'field-hint bad test-result'}>{result.text}</p>}
      {state.alertLog.length > 0 && (
        <div className="alert-group">
          <h4>{t('settings.alerts.recent')}</h4>
          <ul className="alert-log">
            {state.alertLog.slice(0, 4).map((e, i) => (
              <li key={`${e.at}-${i}`}>
                <time>{time(e.at)}</time>
                <span>
                  {alertBody(t, lang, e)} {e.test && <em className="tag">{t('settings.alerts.testTag')}</em>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Block>
  );
}

function ProviderBlock({ id, state, t, children }: { id: ProviderId; state: AppState; t: TFn; children: ReactNode }) {
  return (
    <Block
      title={
        <span className="block-title">
          <span className="mini-icon" data-provider={id}>
            <ProviderIcon id={id} />
          </span>
          {t(`provider.${id}`)}
        </span>
      }
    >
      {children}
      <MockBlock id={id} ps={state.settings.providers[id]} t={t} />
    </Block>
  );
}

export function Settings({ state, t, lang }: { state: AppState; t: TFn; lang: Lang }) {
  const s = state.settings;
  const set = (patch: Partial<typeof s>) => void api().saveSettings(patch);
  return (
    <div className="settings">
      <DisplaySection state={state} t={t} />
      <AlertsSection state={state} t={t} lang={lang} />

      <Block title={t('settings.general')}>
        <Line label={t('settings.language')}>
          <Segmented value={s.language} options={[{ v: 'system', label: t('settings.language.system') }, { v: 'zh', label: '中文' }, { v: 'en', label: 'EN' }]} onChange={(language) => set({ language })} />
        </Line>
        <Line label={t('settings.theme')}>
          <Segmented value={s.theme} options={[{ v: 'system', label: t('settings.theme.system') }, { v: 'light', label: t('settings.theme.light') }, { v: 'dark', label: t('settings.theme.dark') }]} onChange={(theme) => set({ theme })} />
        </Line>
        <WindowControls state={state} t={t} />
        <Line label={t('settings.autoLaunch')}>
          <Toggle on={s.autoLaunch} onChange={(autoLaunch) => set({ autoLaunch })} label={t('settings.autoLaunch')} />
        </Line>
        <Line label={t('settings.refresh')}>
          <Segmented value={String(s.refreshMinutes)} options={[10, 30, 60, 120, 240].map((m) => ({ v: String(m), label: m >= 60 ? t('settings.refresh.hour', { n: m / 60 }) : t('settings.refresh.min', { n: m }) }))} onChange={(m) => set({ refreshMinutes: Number(m) })} />
        </Line>
        <p className="field-hint">{t('settings.refresh.quiet')}</p>
        <Line label={t('settings.glass')}>
          <input className="range" type="range" min={0} max={100} value={s.glass} onChange={(e) => set({ glass: Number(e.target.value) })} />
        </Line>
      </Block>

      <ProviderBlock id="deepseek" state={state} t={t}>
        <WebLogin id="deepseek" state={state} t={t} title={t('settings.web.deepseek.title')} help={t('settings.web.deepseek.help')} />
        <Field label={t('settings.deepseek.apiKey')} hint={t('settings.deepseek.help')}>
          <SecretInput name="deepseek.apiKey" isSet={state.secrets['deepseek.apiKey']} saveLabel={t('common.save')} clearLabel={t('common.clear')} setLabel={t('common.set')} placeholder="sk-…" onSave={(n, v) => void api().setSecret(n, v)} />
        </Field>
      </ProviderBlock>

      <ProviderBlock id="grok" state={state} t={t}>
        <WebLogin id="grok" state={state} t={t} title={t('settings.web.grok.title')} help={t('settings.web.grok.help')} extra={t('settings.web.grok.lang')} />
        <BrowserLine state={state} t={t} />
      </ProviderBlock>

      <p className="secure-note" data-kind={state.secureBackend}>
        {t(state.secureBackend === 'keychain' && state.platform === 'win32' ? 'settings.secure.keychain.win32' : `settings.secure.${state.secureBackend}`)}
      </p>
      <p className="s-about">QuotaGlass · {t('settings.version', { v: state.version })}</p>
    </div>
  );
}
