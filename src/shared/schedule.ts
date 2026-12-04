/** Local clock hours (inclusive start, exclusive end) in which scheduled refreshes are suppressed. */
export const QUIET_START_HOUR = 0;
export const QUIET_END_HOUR = 6;

/** True between local midnight and 06:00 (system local time). Manual refreshes ignore this. */
export function inQuietHours(now: Date | number = new Date()): boolean {
  const h = new Date(now).getHours();
  return h >= QUIET_START_HOUR && h < QUIET_END_HOUR;
}

/** Milliseconds until the quiet window ends (0 when not currently quiet). */
export function msUntilQuietEnd(now: Date | number = new Date()): number {
  const d = new Date(now);
  if (!inQuietHours(d)) return 0;
  const end = new Date(d);
  end.setHours(QUIET_END_HOUR, 0, 0, 0);
  return end.getTime() - d.getTime();
}
