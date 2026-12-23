import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import CopyLink from "@/components/CopyLink";
import Top from "@/components/Top";
import { get, isBbl, newYorkDay, timelineUrls } from "@/lib/city";
import { title } from "@/lib/match";
import { type Complaint, timeline, type Violation } from "@/lib/timeline";

type Props = { params: Promise<{ bbl: string }> };
type Name = { house: string; street: string; boro: string; zip?: string };
export const revalidate = 3600;
const load = cache(async (bbl: string) => {
  const u = timelineUrls(bbl, newYorkDay());
  const [complaints, violations, names] = await Promise.all([get(u.complaints, 3600), get(u.violations, 3600), get(u.names, 86400)]) as [Complaint[], Violation[], Name[]];
  return { complaints, violations, names: [...new Set(names.map((n) => title(`${n.house} ${n.street}, ${n.boro}`)))] };
});
const day = (s: string) => new Date(`${s}T12:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "long", day: "numeric", year: "numeric" });
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { bbl } = await params;
  if (!isBbl(bbl)) return { title: "Building not found | NoHeat Line" };
  const name = await load(bbl).then((d) => d.names[0], () => undefined);
  return { title: `${name ?? "Building record"} | NoHeat Line`, description: "Heat complaints and serious heat violations from city records.", robots: { index: false } };
}
export default async function Page({ params }: Props) {
  const { bbl } = await params;
  if (!isBbl(bbl)) notFound(); // before anything is sent, so a bad link is a real 404
  return <><Top /><main className="tool"><Suspense fallback={<p className="lead" role="status">Looking up the city&apos;s records…</p>}><Record bbl={bbl} /></Suspense></main></>;
}
async function Record({ bbl }: { bbl: string }) {
  const { complaints, violations, names } = await load(bbl), entries = timeline(complaints, violations), open = violations.reduce((s, v) => s + (v.status === "Open" ? +v.n : 0), 0);
  return <>
    <h1>{names[0] ?? "Building record"}</h1>
    <p className="lead">{count(complaints.length, "heat complaint")} in two years. {open ? `${count(open, "serious heat violation")} still open.` : "No serious heat violations open."}</p>
    {names.length > 1 && <p className="fine">This tax lot also holds {names.slice(1, 6).join("; ")}{names.length > 6 && ` and ${names.length - 6} more`}.</p>}
    {!names.length && <p className="fine">The city&apos;s housing register has no building for this lot. It may be an office, a small home or a public building.</p>}
    <CopyLink />
    {entries.length ? <ol className="line-list">{entries.map((e) => <li key={e.day}><time dateTime={e.day}>{day(e.day)}</time><div>
      {e.complaints > 0 && <p><b>{count(e.complaints, "heat complaint")}</b>{e.how.length > 0 && <span>{e.how.join(". ")}.</span>}</p>}
      {e.open > 0 && <p className="bad"><b>{count(e.open, "serious heat violation")}, still open</b></p>}
      {e.closed > 0 && <p><b>{count(e.closed, "serious heat violation")}, now closed</b></p>}</div></li>)}</ol>
      : <p className="sum">No heat complaints or serious heat violations in the last two years.</p>}
    <p className="fine">From NYC Open Data, refreshed about once an hour. Complaints are what people reported, not proof. An open violation may already be fixed but not cleared in the city&apos;s records yet.</p>
  </>;
}
