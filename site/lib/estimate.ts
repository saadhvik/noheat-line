/** Calls that arrive while the ticket system is down. With no queue, each one is lost. */
export function atRisk(callsPerHour: number, minutesDown: number) {
  const n = Math.round((callsPerHour * minutesDown) / 60);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}
