/** Allow `max` requests per visitor in each window. Kept in memory, so each server copy counts on its own. */
export function limiter(max: number, windowMs: number) {
  const seen = new Map<string, { n: number; until: number }>();
  return (who: string, now = Date.now()) => {
    if (seen.size > 5000) for (const [k, v] of seen) if (v.until <= now) seen.delete(k);
    const s = seen.get(who);
    if (!s || s.until <= now) { seen.set(who, { n: 1, until: now + windowMs }); return true; }
    return ++s.n <= max;
  };
}
export const visitor = (req: Request) => req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
export const tooMany = () => Response.json({ error: "That's a lot of lookups at once." }, { status: 429, headers: { "Retry-After": "60" } });
