import { newYorkDay } from "@/lib/city";
import { limiter, tooMany, visitor } from "@/lib/limit";
import { dayTemperatures } from "@/lib/weather";

const allow = limiter(60, 60_000);
export async function GET(req: Request) {
  const day = new URL(req.url).searchParams.get("day") ?? "", today = newYorkDay(), age = Date.parse(today) - Date.parse(day);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(age >= 0 && age <= 800 * 864e5)) return Response.json({ error: "Pick a day in the last two years." }, { status: 400 });
  if (!allow(visitor(req))) return tooMany();
  return Response.json({ hours: await dayTemperatures(day, today) }, { headers: { "Cache-Control": "public, max-age=600" } });
}
