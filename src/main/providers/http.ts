import { ProviderFailure } from './types';

export async function httpJson<T>(
  url: string,
  init: RequestInit & { signal: AbortSignal },
  label: string,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, init);
  } catch (e) {
    if (init.signal.aborted) throw new ProviderFailure('network', `${label}: timeout`);
    throw new ProviderFailure('network', `${label}: ${(e as Error).message}`);
  }
  const text = await res.text();
  if (!res.ok) {
    const snippet = text.slice(0, 200).replace(/\s+/g, ' ');
    if (res.status === 401 || res.status === 403) throw new ProviderFailure('auth', `${label}: HTTP ${res.status} ${snippet}`);
    if (res.status === 400 && /api key|credentials|unauthent/i.test(snippet)) throw new ProviderFailure('auth', `${label}: HTTP 400 ${snippet}`);
    if (res.status === 429) throw new ProviderFailure('rate', `${label}: HTTP 429`);
    if (res.status >= 500) throw new ProviderFailure('server', `${label}: HTTP ${res.status}`);
    throw new ProviderFailure('unknown', `${label}: HTTP ${res.status} ${snippet}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderFailure('server', `${label}: invalid JSON`);
  }
}

export const DAY = 86_400_000;

export function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
