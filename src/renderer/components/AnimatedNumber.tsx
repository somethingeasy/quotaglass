import { animate } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { Lang } from '../../shared/i18n';
import type { Unit } from '../../shared/types';
import { formatAmount } from '../format';

/** Counts up to `amount`; dates and tiny values snap. */
export function AnimatedNumber({ amount, unit, lang, className }: { amount: number; unit?: Unit; lang: Lang; className?: string }) {
  const [shown, setShown] = useState(unit === 'date' ? amount : 0);
  const from = useRef(unit === 'date' ? amount : 0);

  useEffect(() => {
    if (unit === 'date') {
      setShown(amount);
      return;
    }
    const controls = animate(from.current, amount, {
      duration: 0.7,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => {
        from.current = v;
        setShown(v);
      },
    });
    return () => controls.stop();
  }, [amount, unit]);

  return <span className={className}>{formatAmount(shown, unit, lang)}</span>;
}
