import data from "@/data/runs.json";
import { resultCsv, type Runs, stormCsv } from "@/lib/open-test";
const runs = data as unknown as Runs;
export const dynamic = "force-static", dynamicParams = false;
export const generateStaticParams = () => ["storm", ...Object.keys(runs.runs)].map((n) => ({ file: `${n}.csv` }));
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const name = (await params).file.replace(/\.csv$/, ""), text = name === "storm" ? stormCsv(runs) : resultCsv(runs.runs[name].rows);
  return new Response(text, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` } });
}
