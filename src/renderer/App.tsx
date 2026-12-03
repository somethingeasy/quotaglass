import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ProviderId } from '../shared/types';
import { Card } from './components/Card';
import { IconBack, IconClose, IconGear, IconPin, IconRefresh } from './components/Icons';
import { Settings } from './components/Settings';
import { Wallpaper } from './components/Wallpaper';
import { useAppState, useLang, useNow } from './hooks';

const EASE = [0.22, 1, 0.36, 1] as const;

function AutoHeight({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setH(el.getBoundingClientRect().height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <motion.div className="auto-h" initial={false} animate={h === null ? undefined : { height: h }} transition={{ duration: 0.34, ease: EASE }}>
      <div ref={ref}>{children}</div>
    </motion.div>
  );
}

export function App() {
  const state = useAppState();
  const { lang, t } = useLang(state);
  const now = useNow();
  const [view, setView] = useState<'main' | 'settings'>('main');
  const panelRef = useRef<HTMLDivElement>(null);
  const drag = useDragControls();

  useEffect(() => window.quotaglass.onOpenSettings(() => setView('settings')), []);

  const demo = state?.demo ?? false;
  useEffect(() => {
    const el = panelRef.current;
    if (!el || demo) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => window.quotaglass.resize(Math.ceil(el.getBoundingClientRect().height)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [demo, state === null]);

  const toggleCollapsed = useCallback(
    (id: ProviderId) => {
      if (!state) return;
      const collapsed = { ...state.settings.collapsed, [id]: !state.settings.collapsed[id] };
      void window.quotaglass.saveSettings({ collapsed });
    },
    [state],
  );

  if (!state) return null;
  const s = state.settings;
  const refreshing = state.refreshing.length > 0;
  const cards = s.display.cardOrder.filter((id) => s.providers[id].enabled);
  const g = s.glass / 100;
  const alpha = state.material === 'mica' ? 0.32 + g * 0.45 : state.nativeBlur ? 0.1 + g * 0.42 : demo ? 0.28 + g * 0.42 : 0.55 + g * 0.4;

  return (
    <div
      className="stage"
      data-theme={state.isDark ? 'dark' : 'light'}
      data-platform={state.platform}
      data-demo={demo}
      data-native-blur={state.nativeBlur}
      data-material={state.material}
      data-layout={s.display.layout}
      style={{ ['--panel-a' as string]: alpha.toFixed(3), ['--maxbody' as string]: `${Math.max(320, demo ? window.innerHeight - 100 : window.screen.availHeight - 140)}px` }}
    >
      {demo && <Wallpaper />}
      <motion.div ref={panelRef} className="panel" drag={demo} dragListener={false} dragControls={drag} dragMomentum={false}>
        <header className="top" onPointerDown={(e) => demo && drag.start(e)}>
          <div className="brand">
            <span className="logo" />
            <div>
              <div className="brand-name">QuotaGlass</div>
              <div className="brand-sub">{t(view === 'settings' ? 'settings.title' : 'app.tagline')}</div>
            </div>
          </div>
          <div className="top-actions">
            <AnimatePresence initial={false} mode="popLayout">
              {view === 'main' ? (
                <motion.div key="m" className="top-group" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.15 }}>
                  <button className="icon-btn" title={t('common.refresh')} onClick={() => void window.quotaglass.refresh()}>
                    <motion.span
                      style={{ display: 'inline-flex' }}
                      animate={{ rotate: refreshing ? 360 : 0 }}
                      transition={refreshing ? { repeat: Infinity, duration: 0.9, ease: 'linear' } : { duration: 0.35 }}
                    >
                      <IconRefresh />
                    </motion.span>
                  </button>
                  <button className="icon-btn" data-on={s.windowMode === 'top'} title={t('common.pin')} onClick={() => void window.quotaglass.saveSettings({ windowMode: s.windowMode === 'top' ? 'normal' : 'top' })}>
                    <IconPin on={s.windowMode === 'top'} />
                  </button>
                  <button className="icon-btn" title={t('common.settings')} onClick={() => setView('settings')}>
                    <IconGear />
                  </button>
                </motion.div>
              ) : (
                <motion.div key="s" className="top-group" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.15 }}>
                  <button className="chip-btn" onClick={() => setView('main')}>
                    <IconBack />
                    {t('common.back')}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
            <button className="icon-btn" title={t('common.hide')} onClick={() => (demo ? undefined : window.quotaglass.hide())}>
              <IconClose />
            </button>
          </div>
        </header>

        <AutoHeight>
          <AnimatePresence mode="wait" initial={false}>
            {view === 'main' ? (
              <motion.div key="main" className="list" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22, ease: EASE }}>
                {cards.map((id, i) => (
                  <motion.div
                    key={id}
                    layout="position"
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.05 * i, duration: 0.4, ease: EASE, layout: { duration: 0.36, ease: EASE } }}
                  >
                    <Card
                      id={id}
                      snap={state.snapshots[id]}
                      refreshing={state.refreshing.includes(id)}
                      collapsed={!!s.collapsed[id]}
                      now={now}
                      lang={lang}
                      t={t}
                      display={s.display}
                      alertSettings={s.alerts}
                      loginOpen={state.webLoginOpen === id}
                      onToggle={() => toggleCollapsed(id)}
                      onRefresh={() => void window.quotaglass.refresh(id)}
                      onConfigure={() => setView('settings')}
                      onLogin={() => void window.quotaglass.webLogin(id).then((r) => !r.ok && r.message === 'no-browser' && setView('settings'))}
                    />
                  </motion.div>
                ))}
                {cards.length === 0 && <p className="empty">{t('status.unconfigured.desc')}</p>}
              </motion.div>
            ) : (
              <motion.div key="settings" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.22, ease: EASE }}>
                <Settings state={state} t={t} lang={lang} />
              </motion.div>
            )}
          </AnimatePresence>
        </AutoHeight>
      </motion.div>
    </div>
  );
}
