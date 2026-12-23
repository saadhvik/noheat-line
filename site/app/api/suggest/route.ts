import { cleanQuery, get } from "@/lib/city";
import { limiter, tooMany, visitor } from "@/lib/limit";
import { title } from "@/lib/match";

const allow = limiter(240, 60_000);

type Feature = { properties: { name: string; borough?: string; postalcode?: string; addendum?: { pad?: { bbl?: string; bin?: string } } } };

export async function GET(req: Request) {
  const q = cleanQuery(new URL(req.url).searchParams.get("q"));
  if (q.length < 4) return Response.json({ places: [] });
  if (!allow(visitor(req))) return tooMany();
  try {
    const d = await get(`https://geosearch.planninglabs.nyc/v2/autocomplete?size=6&text=${encodeURIComponent(q)}`, 86400);
    const seen = new Set<string>(); // the city lists one building under every spelling of its street
    const places = (d.features as Feature[]).flatMap(({ properties: p }) =>
      p.addendum?.pad?.bbl && !seen.has(p.addendum.pad.bbl) && seen.add(p.addendum.pad.bbl) ? [{ bbl: p.addendum.pad.bbl, bin: p.addendum.pad.bin, label: [title(p.name), p.borough, p.postalcode].filter(Boolean).join(", ") }] : []);
    return Response.json({ places }, { headers: { "Cache-Control": "public, max-age=3600" } });
  } catch {
    return Response.json({ error: "The city's address search isn't answering." }, { status: 502 });
  }
}
