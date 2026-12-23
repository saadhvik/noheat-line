import { cleanQuery, get, housingLot, listUrls, newYorkDay, register } from "@/lib/city";
import { limiter, tooMany, visitor } from "@/lib/limit";
import { type Line, rank } from "@/lib/list";
import { type Found, match, splitLines } from "@/lib/match";

export const maxDuration = 60;
const MOST = 50, allow = limiter(6, 60_000);
type Feature = { properties: { housenumber?: string; street?: string; borough?: string; postalcode?: string; addendum?: { pad?: { bbl?: string; bin?: string } } } };

async function lookUp(line: string) {
  const d = await get(`https://geosearch.planninglabs.nyc/v2/search?size=20&text=${encodeURIComponent(cleanQuery(line))}`, 86400);
  return (d.features as Feature[]).flatMap(({ properties: p }): Found[] =>
    p.housenumber && p.street && p.addendum?.pad?.bbl ? [{ house: p.housenumber, street: p.street, borough: p.borough ?? "", zip: p.postalcode ?? "", bbl: p.addendum.pad.bbl, bin: p.addendum.pad.bin }] : []);
}

export async function POST(req: Request) {
  if (!allow(visitor(req))) return tooMany();
  const body = +(req.headers.get("content-length") ?? 0) > 10_000 ? null : await req.text();
  if (body === null || body.length > 10_000) return Response.json({ error: "That list is too long. Paste up to 50 addresses." }, { status: 413 });
  const { lines, left } = splitLines(body, MOST);
  if (!lines.length) return Response.json({ error: "Paste at least one address." }, { status: 400 });
  try {
    const answers: { typed: string; found: Found[] | null }[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let i; (i = next++) < lines.length;) answers[i] = { typed: lines[i], found: await lookUp(lines[i]).catch(() => null) };
    }));
    if (answers.every((a) => !a.found)) throw new Error("address search is down");
    const matched = answers.map((a) => ({ typed: a.typed, down: !a.found, m: match(a.typed, a.found ?? []) }));
    const lots = await register(matched.map((a) => (a.m.status === "one" ? a.m.bin : null)));
    const one = matched.flatMap((a) => (a.m.status === "one" ? [{ typed: a.typed, bbl: housingLot(a.m.bbl, a.m.bin, lots), label: a.m.label }] : []));
    const places = [...new Map(one.map((o) => [o.bbl, o])).values()], today = newYorkDay();
    let buildings: Line[] = [];
    if (places.length) {
      const u = listUrls(places.map((p) => p.bbl), today);
      const [v, c] = await Promise.all([get(u.violations, 3600), get(u.complaints, 3600)]) as
        [{ boroid: string; block: string; lot: string; n: string; oldest: string }[], { bbl: string; season: string; week: string; latest: string }[]];
      const open = new Map(v.map((r) => [r.boroid + r.block.padStart(5, "0") + r.lot.padStart(4, "0"), r])), calls = new Map(c.map((r) => [r.bbl, r]));
      buildings = rank(places.map((p) => ({ ...p, violations: +(open.get(p.bbl)?.n ?? 0), oldest: open.get(p.bbl)?.oldest?.slice(0, 10) ?? null,
        week: +(calls.get(p.bbl)?.week ?? 0), season: +(calls.get(p.bbl)?.season ?? 0), latest: calls.get(p.bbl)?.latest?.slice(0, 10) ?? null })));
    }
    return Response.json({ today, buildings, left, same: one.length - places.length,
      ask: matched.flatMap((a) => (a.m.status === "many" ? [{ typed: a.typed, choices: a.m.choices.slice(0, 6) }] : [])),
      missing: matched.flatMap((a) => (a.m.status === "none" ? [{ typed: a.typed, why: a.down ? "The address search didn't answer for this one" : "No exact match in the city's records" }] : [])) });
  } catch {
    return Response.json({ error: "The city's data site isn't answering." }, { status: 502 });
  }
}
