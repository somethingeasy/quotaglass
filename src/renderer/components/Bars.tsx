import { motion } from 'framer-motion';
import { useState } from 'react';
import type { Lang } from '../../shared/i18n';
import type { Series } from '../../shared/types';
import { formatAmount, weekdayLabel } from '../format';

export function Bars({ series, lang, label }: { series: Series; lang: Lang; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...series.points.map((p) => p.v), 0.0001);
  const last = series.points.length - 1;
  const focus = hover ?? last;
  const p = series.points[focus];
  return (
    <div className="bars">
      <div className="bars-head">
        <span>{label}</span>
        {p && <span className="bars-val">{formatAmount(p.v, series.unit, lang)}</span>}
      </div>
      <div className="bars-plot" onMouseLeave={() => setHover(null)}>
        {series.points.map((pt, i) => (
          <div key={pt.t} className="bar-col" onMouseEnter={() => setHover(i)}>
            <div className="bar-track">
              <motion.div
                className="bar"
                data-today={i === last}
                data-hover={hover === i}
                initial={{ height: 0 }}
                animate={{ height: `${Math.max(4, (pt.v / max) * 100)}%` }}
                transition={{ duration: 0.6, delay: 0.04 * i, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <span className="bar-label">{weekdayLabel(pt.t, lang)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
