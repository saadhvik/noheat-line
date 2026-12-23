/** Everything we ask the city for. Only these two hosts are ever called, and only with checked values. */
const DATA = "https://data.cityofnewyork.us/resource";
const HEAT_ORDERS = "'666','966','670','970','577'"; // open class C orders about heat or hot water supply

export async function get(url: string, revalidate: number) {
  const r = await fetch(url, { next: { revalidate }, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`city data answered ${r.status}`);
  return r.json();
}
export const cleanQuery = (q: string | null) => (q ?? "").replace(/[^\p{L}\p{N}\s,.'#/-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80);
export const isBbl = (s: string | null): s is string => /^[1-5]\d{9}$/.test(s ?? "");

/** October 1 of the heat season that `today` (YYYY-MM-DD) is in, or of the last one. */
export const seasonStart = (today: string) => `${+today.slice(5, 7) >= 10 ? +today.slice(0, 4) : +today.slice(0, 4) - 1}-10-01`;

const query = (set: string, p: Record<string, string>) => `${DATA}/${set}.json?${new URLSearchParams(Object.entries(p).map(([k, v]) => [`$${k}`, v]))}`;
const lot = (bbl: string) => { if (!isBbl(bbl)) throw new Error("not a lot number"); return `(boroid='${bbl[0]}' and block='${+bbl.slice(1, 6)}' and lot='${+bbl.slice(6)}')`; };
const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00Z`) - n * 864e5).toISOString().slice(0, 10);
export const newYorkDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

export function urls(bbl: string, today: string) {
  const yearAgo = `${+today.slice(0, 4) - 1}-${today.slice(5, 7)}-01`;
  return {
    violations: query("wvxf-dwi5", { select: "count(*) as n,min(inspectiondate) as oldest",
      where: `${lot(bbl)} and violationstatus='Open' and class='C' and ordernumber in(${HEAT_ORDERS})` }),
    complaints: query("ygpa-z7cr", { select: "date_trunc_ym(received_date) as month,count(distinct complaint_id) as n,max(received_date) as latest",
      where: `bbl='${bbl}' and major_category='HEAT/HOT WATER' and received_date>='${yearAgo}'`, group: "month", order: "month" }),
  };
}

/** Counts for a whole watch list in two questions: open violations, and complaints this week and this season. */
export function listUrls(bbls: string[], today: string) {
  const lots = bbls.map(lot).join(" or ");
  return {
    violations: query("wvxf-dwi5", { select: "boroid,block,lot,count(*) as n,min(inspectiondate) as oldest", group: "boroid,block,lot", limit: "200",
      where: `(${lots}) and violationstatus='Open' and class='C' and ordernumber in(${HEAT_ORDERS})` }),
    complaints: query("ygpa-z7cr", { select: `bbl,count(distinct complaint_id) as season,count(distinct case(received_date>='${minusDays(today, 7)}',complaint_id)) as week,max(received_date) as latest`,
      group: "bbl", limit: "200", where: `bbl in(${bbls.map((b) => `'${b}'`).join(",")}) and major_category='HEAT/HOT WATER' and received_date>='${seasonStart(today)}'` }),
  };
}

/** Two years of heat complaints and serious heat violations for one lot, plus the addresses on it. */
export function timelineUrls(bbl: string, today: string) {
  const since = `${+today.slice(0, 4) - 2}${today.slice(4)}`.replace("02-29", "02-28");
  return {
    complaints: query("ygpa-z7cr", { select: "complaint_id,min(received_date) as at,max(status_description) as text", group: "complaint_id", order: "at desc", limit: "1000",
      where: `bbl='${isBbl(bbl) ? bbl : ""}' and major_category='HEAT/HOT WATER' and received_date>='${since}'` }),
    violations: query("wvxf-dwi5", { select: "inspectiondate as at,violationstatus as status,count(*) as n", group: "at,status", order: "at desc", limit: "500",
      where: `${lot(bbl)} and class='C' and ordernumber in(${HEAT_ORDERS}) and (inspectiondate>='${since}' or violationstatus='Open')` }),
    names: query("kj4p-ruqc", { select: "housenumber as house,streetname as street,boro,zip", order: "legalstories desc", limit: "20", where: lot(bbl) }),
  };
}

/** What a closing text says happened. First match wins, as in eval/aftermath.py. */
export function outcome(text = "") {
  const kinds: [string, string[]][] = [
    ["Inspected, violation issued", ["violation was issued", "Violations were issued", "Violations were previously issued"]],
    ["Inspected, no violation found", ["did not violate"]],
    ["Inspectors could not get in", ["not able to gain access", "unable to complete the inspection"]],
    ["Someone in the building said heat was back", ["occupant of the building confirmed"]],
    ["A tenant told the city it was fixed", ["contacted a tenant in the building and verified"]],
    ["Someone at the phone number on file said it was fixed", ["called the telephone number on file"]],
    ["Still open", ["conditions are still open"]]];
  return kinds.find(([, words]) => words.some((w) => text.includes(w)))?.[0] ?? "";
}

/** Condos have two lot numbers: the address search gives one and the housing records use the other. The building number (BIN)
 *  is the same in both, so ask the housing register which lot it files that building under. */
export type Registered = { bin: string; boroid: string; block: string; lot: string };
const realBin = (b?: string | null): b is string => /^[1-5]\d{6}$/.test(b ?? "") && !b!.endsWith("000000");
export function registerUrl(bins: (string | null | undefined)[]) {
  const ok = [...new Set(bins.filter(realBin))];
  return ok.length ? query("kj4p-ruqc", { select: "bin,boroid,block,lot", limit: "1000", where: `bin in(${ok.map((b) => `'${b}'`).join(",")})` }) : null;
}
export function housingLot(bbl: string, bin: string | null | undefined, rows: Registered[]) {
  const lots = rows.filter((r) => r.bin === bin).map((r) => r.boroid + r.block.padStart(5, "0") + r.lot.padStart(4, "0")).filter(isBbl);
  return !lots.length || lots.includes(bbl) ? bbl : lots[0];
}
export async function register(bins: (string | null | undefined)[]): Promise<Registered[]> {
  const url = registerUrl(bins);
  return url ? get(url, 86400) : [];
}
