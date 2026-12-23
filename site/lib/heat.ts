/** New York City's heat rules, the same as src/noheat/triage.py. Times are New York wall clock: YYYY-MM-DDTHH:MM. */
export type Reading = { at: string; inside: number; outside: number | null };
export type Judged = { need: number | null; short: number; verdict: "below" | "ok" | "none" | "unknown" };

/** The lowest legal indoor temperature, or null when no heat is required. An unknown outside temperature counts as cold. */
export function legalMinimumAt(at: string, outside: number | null): number | null {
  const month = +at.slice(5, 7), hour = +at.slice(11, 13);
  if (month >= 6 && month <= 9) return null;
  if (hour >= 6 && hour < 22) return outside === null || outside < 55 ? 68 : null;
  return 62;
}
export function judge({ at, inside, outside }: Reading): Judged {
  const need = legalMinimumAt(at, outside);
  if (need === 68 && outside === null) return { need: null, short: 0, verdict: "unknown" };
  if (need === null) return { need, short: 0, verdict: "none" };
  const short = Math.max(0, Math.round((need - inside) * 10) / 10);
  return { need, short, verdict: short ? "below" : "ok" };
}
export const when = (at: string) => new Date(`${at}:00Z`).toLocaleString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Text a tenant can paste into a 311 heat complaint. Empty when no reading was below the minimum. */
export function requestText(address: string, readings: Reading[]) {
  const low = readings.map((r) => ({ ...r, ...judge(r) })).filter((r) => r.verdict === "below").sort((a, b) => a.at.localeCompare(b.at));
  if (!low.length) return "";
  return [`There is not enough heat${address.trim() ? ` at ${address.trim()}` : " in my apartment"}. These are my own thermometer readings:`,
    ...low.map((r) => `- ${when(r.at)}: ${r.inside}°F inside${r.outside === null ? "" : `, ${Math.round(r.outside)}°F outside`}. The legal minimum then was ${r.need}°F.`)].join("\n");
}
