import type { ProviderId } from '../../shared/types';

const common = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function ProviderIcon({ id }: { id: ProviderId }) {
  switch (id) {
    case 'deepseek':
      return (
        <svg {...common}>
          <path d="M12 3.2c3.4 3.9 5.6 6.6 5.6 9.7a5.6 5.6 0 0 1-11.2 0c0-3.1 2.2-5.8 5.6-9.7Z" />
          <path d="M9.2 13.4c.4 1.5 1.5 2.4 3 2.5" />
        </svg>
      );
    case 'grok':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" />
          <path d="M8.2 15.8 15.8 8.2" />
        </svg>
      );
  }
}

export const IconRefresh = () => (
  <svg {...common} width={18} height={18}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7" />
    <path d="M20 4.5V11h-6.5" />
  </svg>
);
export const IconGear = () => (
  <svg {...common} width={18} height={18}>
    <circle cx="12" cy="12" r="3.1" />
    <path d="M19.4 14.4a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h0a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5h0a1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v0a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z" />
  </svg>
);
export const IconPin = ({ on }: { on: boolean }) => (
  <svg {...common} width={18} height={18} fill={on ? 'currentColor' : 'none'}>
    <path d="M9 4h6l-1 5 3 3v1.5H7V12l3-3-1-5Z" />
    <path d="M12 13.5V20" />
  </svg>
);
export const IconClose = () => (
  <svg {...common} width={18} height={18}>
    <path d="M6 12h12" />
  </svg>
);
export const IconChevron = () => (
  <svg {...common} width={18} height={18}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);
export const IconBack = () => (
  <svg {...common} width={18} height={18}>
    <path d="m15 6-6 6 6 6" />
  </svg>
);
export const IconAlert = () => (
  <svg {...common} width={16} height={16}>
    <path d="M12 4 3 19.5h18L12 4Z" />
    <path d="M12 10v4M12 17h.01" />
  </svg>
);
export const IconOffline = () => (
  <svg {...common} width={16} height={16}>
    <path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01M3 3l18 18" />
  </svg>
);
export const IconKey = () => (
  <svg {...common} width={16} height={16}>
    <circle cx="8" cy="15" r="4" />
    <path d="m11 12 8-8M16 7l3 3" />
  </svg>
);
export const IconInfo = () => (
  <svg {...common} width={17} height={17}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);
export const IconGrip = () => (
  <svg {...common} width={16} height={16} strokeWidth={2.4}>
    <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
  </svg>
);
export const IconCheck = () => (
  <svg {...common} width={14} height={14} strokeWidth={2.4}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const IconLogin = () => (
  <svg {...common} width={15} height={15}>
    <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 8l-4 4 4 4M6 12h10" />
  </svg>
);
export const IconExternal = () => (
  <svg {...common} width={14} height={14}>
    <path d="M14 5h5v5M19 5l-8 8M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" />
  </svg>
);
