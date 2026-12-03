import { useEffect, useMemo, useState } from 'react';
import { makeT, resolveLang, type Lang } from '../shared/i18n';
import type { AppState } from '../shared/types';

export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    let alive = true;
    void window.quotaglass.getState().then((s) => alive && setState(s));
    const off = window.quotaglass.onState((s) => setState(s));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return state;
}

export function useLang(state: AppState | null): { lang: Lang; t: ReturnType<typeof makeT> } {
  const pref = state?.settings.language ?? 'system';
  const lang = resolveLang(pref, navigator.language);
  const t = useMemo(() => makeT(lang), [lang]);
  return { lang, t };
}

export function useNow(intervalMs = 20_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
