import { get, housingLot, isBbl, newYorkDay, register, seasonStart, urls } from "@/lib/city";
import { limiter, tooMany, visitor } from "@/lib/limit";

const allow = limiter(60, 60_000);

export async function GET(req: Request) {
  const asked = new URL(req.url).searchParams, given = asked.get("bbl"), bin = asked.get("bin");
  if (!isBbl(given)) return Response.json({ error: "Pick an address from the list." }, { status: 400 });
  if (!allow(visitor(req))) return tooMany();
  const today = newYorkDay();
  try {
    const bbl = housingLot(given, bin, await register([bin])), u = urls(bbl, today);
    const [v, c] = await Promise.all([get(u.violations, 3600), get(u.complaints, 3600)]) as
      [{ n: string; oldest?: string }[], { month: string; n: string; latest: string }[]];
    const season = seasonStart(today);
    return Response.json({ bbl,
      violations: +v[0].n, oldest: v[0].oldest?.slice(0, 10) ?? null, season,
      complaints: c.filter((m) => m.month.slice(0, 10) >= season).reduce((s, m) => s + +m.n, 0),
      latest: c.at(-1)?.latest.slice(0, 10) ?? null, months: c.map((m) => ({ month: m.month.slice(0, 7), n: +m.n })),
    }, { headers: { "Cache-Control": "public, max-age=600" } });
  } catch {
    return Response.json({ error: "The city's data site isn't answering." }, { status: 502 });
  }
}
