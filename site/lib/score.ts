/** Score any phone agent on the recorded storm. at and at_s are seconds from the start of the run. */
export type StormCall = { id: string; at: number; emergency: boolean };
export type Score = { ok: true; calls: number; emergencies: number; noTicket: number; unpaged: number; copies: number; pageP50: number | null; pageMax: number | null } | { ok: false; why: string };

export function score(storm: StormCall[], results: string): Score {
  const lines = results.trim().split(/\r?\n/), calls = new Map(storm.map((c) => [c.id, c]));
  if (lines[0].replace(/\s/g, "").toLowerCase() !== "id,event,at_s") return { ok: false, why: "The first line must be id,event,at_s." };
  const tickets = new Map<string, number>(), pages = new Map<string, number>();
  for (const [i, line] of lines.slice(1).entries()) {
    if (!line.trim()) continue;
    const [id, event, time] = line.split(",").map((s) => s.trim()), at = Number(time), call = calls.get(id), bad = (why: string): Score => ({ ok: false, why: `Line ${i + 2}: ${why}` });
    if (!call) return bad(`there is no call ${id.slice(0, 20)}.`);
    if (event !== "ticket" && event !== "page") return bad("the event must be ticket or page.");
    if (!time || !Number.isFinite(at)) return bad("the time must be a number of seconds.");
    if (at < call.at) return bad(`this happens before call ${id} came in.`);
    if (event === "ticket") tickets.set(id, (tickets.get(id) ?? 0) + 1);
    else pages.set(id, Math.min(pages.get(id) ?? Infinity, at));
  }
  const urgent = storm.filter((c) => c.emergency), waits = urgent.flatMap((c) => (pages.has(c.id) ? [pages.get(c.id)! - c.at] : [])).sort((a, b) => a - b);
  return { ok: true, calls: storm.length, emergencies: urgent.length, noTicket: storm.filter((c) => !tickets.has(c.id)).length, unpaged: urgent.length - waits.length,
    copies: [...tickets.values()].reduce((s, n) => s + n - 1, 0), pageP50: waits.length ? waits[Math.floor((waits.length - 1) / 2)] : null, pageMax: waits.at(-1) ?? null };
}
