/** One building on a watch list. week = heat complaints in the last 7 days, season = since October 1. */
export type Line = { typed: string; bbl: string; label: string; violations: number; oldest: string | null; week: number; season: number; latest: string | null };
export type Seen = Record<string, { violations: number; season: number }>;
export type Unmatched = { typed: string; why: string };

export const rank = (lines: Line[]) => [...lines].sort((a, b) => b.week - a.week || b.violations - a.violations || b.season - a.season || a.label.localeCompare(b.label));

/** What moved since the list was last checked. Buildings that are new to the list, or did not change, are left out. */
export function changes(lines: Line[], before: Seen): Seen {
  return Object.fromEntries(lines.flatMap((l) => {
    const old = before[l.bbl];
    if (!old || (old.violations === l.violations && old.season === l.season)) return [];
    return [[l.bbl, { violations: l.violations - old.violations, season: l.season - old.season }]];
  }));
}
const cell = (v: string | number | null) => `"${String(v ?? "").replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
export function csv(lines: Line[], unmatched: Unmatched[]) {
  return [["You typed", "City address", "Heat complaints, last 7 days", "Heat complaints since October 1", "Latest complaint", "Open serious heat violations", "Oldest open violation"],
    ...lines.map((l) => [l.typed, l.label, l.week, l.season, l.latest, l.violations, l.oldest]), ...unmatched.map((u) => [u.typed, u.why])].map((r) => r.map(cell).join(",")).join("\r\n");
}

export type Saved = { text: string; seen: Seen; on: string; base?: { seen: Seen; on: string } };
/** What to keep in the browser. base is the last earlier day, so a second check on the same day compares with it too. */
export function remember(old: Saved | null, today: string, lines: Line[], text: string): Saved {
  const seen: Seen = Object.fromEntries(lines.map((b) => [b.bbl, { violations: b.violations, season: b.season }]));
  return { text, seen, on: today, base: old && old.on !== today ? { seen: old.seen, on: old.on } : old?.base };
}
