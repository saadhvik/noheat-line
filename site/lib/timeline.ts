import { outcome } from "./city.ts";
export type Complaint = { at: string; text?: string };
export type Violation = { at: string; status: string; n: string };
export type Entry = { day: string; complaints: number; how: string[]; open: number; closed: number };

/** One entry per day, newest first. Many tenants often report the same outage on one day. */
export function timeline(complaints: Complaint[], violations: Violation[]): Entry[] {
  const days = new Map<string, Entry>(), on = (at: string) => {
    const day = at.slice(0, 10);
    if (!days.has(day)) days.set(day, { day, complaints: 0, how: [], open: 0, closed: 0 });
    return days.get(day)!;
  };
  for (const c of complaints) { const e = on(c.at), how = outcome(c.text); e.complaints++; if (how && !e.how.includes(how)) e.how.push(how); }
  for (const v of violations) on(v.at)[v.status === "Open" ? "open" : "closed"] += +v.n;
  return [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
}
