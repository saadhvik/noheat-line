/** One recorded call: when it came in, where, whether it was an emergency, and when a ticket and a page existed. */
export type Row = [called: number, lon: number | null, lat: number | null, emergency: number, ticket: number | null, page: number | null];
export type State = "ahead" | "waiting" | "ticket" | "lost";
export const GIVE_UP_S = 5; // a call that never got a ticket is shown as waiting this long, then as lost

export function stateAt([called, , , , ticket]: Row, t: number): State {
  if (t < called) return "ahead";
  if (ticket !== null) return t >= ticket ? "ticket" : "waiting";
  return t >= called + GIVE_UP_S ? "lost" : "waiting";
}

export function tally(rows: Row[], t: number) {
  const n = { calls: 0, ticket: 0, waiting: 0, lost: 0, unpaged: 0 };
  for (const r of rows) {
    const s = stateAt(r, t);
    if (s === "ahead") continue;
    n.calls++; n[s]++;
    if (r[3] && r[5] === null && t >= r[0] + GIVE_UP_S) n.unpaged++;
  }
  return n;
}

export const lastEvent = (rows: Row[]) => rows.reduce((m, r) => Math.max(m, r[0] + GIVE_UP_S, r[4] ?? 0, r[5] ?? 0), 0);

/** How many of the sorted times are at or before t. */
export function countUpTo(times: number[], t: number) {
  let lo = 0, hi = times.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m + 1; else hi = m; }
  return lo;
}
export const clock = (s: number) => {
  const m = Math.min(1439, Math.floor(s / 60)), h = Math.floor(m / 60);
  return { time: `${h % 12 || 12}:${String(m % 60).padStart(2, "0")}`, half: h < 12 ? "am" : "pm" };
};
