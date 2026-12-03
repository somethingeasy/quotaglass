import type { QuotaGlassApi } from '../shared/types';

declare global {
  interface Window {
    quotaglass: QuotaGlassApi & { onOpenSettings(cb: () => void): () => void };
  }
}
export {};
