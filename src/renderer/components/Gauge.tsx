import { motion } from 'framer-motion';
import type { Tone } from '../../shared/types';

const SEG_COLORS = ['linear-gradient(90deg, var(--accent), var(--accent2))', 'linear-gradient(90deg, #f59e0b, #fbbf24)', 'linear-gradient(90deg, #34d399, #2dd4bf)', 'linear-gradient(90deg, #fb7185, #f472b6)'];
export const SEG_DOTS = ['var(--accent)', '#f59e0b', '#34d399', '#fb7185'];

export function gaugeTone(frac: number): Tone | undefined {
  return frac >= 0.95 ? 'bad' : frac >= 0.8 ? 'warn' : undefined;
}

export function Gauge({
  frac,
  segments,
  tone,
  thin,
  busy,
}: {
  /** used / total, 0..1 */
  frac: number;
  /** each entry is a 0..1 share of the whole bar */
  segments?: number[];
  tone?: Tone;
  thin?: boolean;
  busy?: boolean;
}) {
  const parts = segments && segments.length > 1 ? segments : null;
  return (
    <div className="gauge" data-tone={tone} data-thin={thin}>
      {parts ? (
        <div className="gauge-segs">
          {parts.map((p, i) => (
            <motion.div
              key={i}
              className="gauge-fill"
              style={{ background: SEG_COLORS[i % SEG_COLORS.length] }}
              initial={{ width: 0 }}
              animate={{ width: `${Math.min(100, Math.max(0, p * 100))}%` }}
              transition={{ duration: 0.8, delay: 0.08 * i, ease: [0.22, 1, 0.36, 1] }}
            />
          ))}
        </div>
      ) : (
        <motion.div
          className="gauge-fill"
          initial={{ width: 0 }}
          animate={{ width: `${Math.min(100, Math.max(0, frac * 100))}%` }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        >
          {busy && <span className="gauge-shine" />}
        </motion.div>
      )}
    </div>
  );
}
