import type { ProviderId } from '../../shared/types';
import { deepseek } from './deepseek';
import { grok } from './grok';
import type { Provider } from './types';

export const providers: Record<ProviderId, Provider> = { deepseek, grok };
