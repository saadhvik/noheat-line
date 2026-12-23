/** Match a pasted address against the city's search results. The city's search returns the nearest thing it knows, so an
 *  unknown house number comes back as a different building. Only an exact house number and street is accepted here. */
export type Found = { house: string; street: string; borough: string; zip: string; bbl: string; bin?: string };
export type Choice = { bbl: string; label: string; bin?: string };
export type Match = ({ status: "one" } & Choice) | { status: "many"; choices: Choice[] } | { status: "none" };

const BOROUGHS = ["MANHATTAN", "BRONX", "BROOKLYN", "QUEENS", "STATEN ISLAND"];
const WORDS: Record<string, string> = {
  AVE: "AVENUE", AV: "AVENUE", BLVD: "BOULEVARD", PL: "PLACE", RD: "ROAD", DR: "DRIVE", LN: "LANE", CT: "COURT", PKWY: "PARKWAY", PKY: "PARKWAY",
  TER: "TERRACE", TERR: "TERRACE", SQ: "SQUARE", HWY: "HIGHWAY", TPKE: "TURNPIKE", EXPY: "EXPRESSWAY", PLZ: "PLAZA", CIR: "CIRCLE", BWAY: "BROADWAY",
  GD: "GRAND", GR: "GRAND", FT: "FORT", FIRST: "1", SECOND: "2", THIRD: "3", FOURTH: "4", FIFTH: "5", SIXTH: "6", SEVENTH: "7", EIGHTH: "8", NINTH: "9", TENTH: "10" };
const WAYS: Record<string, string> = { N: "NORTH", S: "SOUTH", E: "EAST", W: "WEST" };
const isWay = (w?: string) => !!w && (w in WAYS || Object.values(WAYS).includes(w));

function street(words: string[]) {
  const w = words[0] === "THE" ? words.slice(1) : words;
  return w.map((x, i) => {
    if (x === "ST") return i === w.length - 1 || (i > 0 && i === w.length - 2 && isWay(w[i + 1])) ? "STREET" : "SAINT";
    if (x in WAYS) return i === 1 && /^(AVE?|AVENUE)$/.test(w[0]) ? x : WAYS[x]; // Avenue S is a street in Brooklyn
    return WORDS[x] ?? x.replace(/^(\d+)(ST|ND|RD|TH)$/, "$1");
  }).join(" ");
}
const plain = (s: string) => s.toUpperCase().replace(/['’.]/g, "").replace(/\s+/g, " ").trim();
const number = (s: string) => plain(s).replace(/-/g, "");

/** What the person typed: house number, street, and a borough or ZIP if they gave one. */
export function typed(line: string) {
  const parts = plain(line).replace(/#\s*\S+/g, " ").replace(/\b(APT|APARTMENT|UNIT|SUITE|STE|ROOM|RM)(\s+[^\s,]+|\d\w*)(?=[\s,]|$)/g, " ").replace(/\b\d+(ST|ND|RD|TH)? (FL|FLOOR)\b/g, " ").split(",");
  let first = parts[0].trim(), borough = "", zip = "";
  const end = new RegExp(`^(.*\\S)\\s+(\\d{5}(?:-\\d{4})?|USA|NYC?|NEW YORK|(?:THE )?BRONX|${BOROUGHS.join("|")})$`);
  const note = (s: string) => {
    if (/^\d{5}/.test(s)) zip ||= s.slice(0, 5);
    else borough ||= BOROUGHS.find((b) => s.endsWith(b)) ?? "";
  };
  for (let p of parts.slice(1)) {
    for (let m; (m = end.exec(p.trim())); p = m[1]) note(m[2]);
    note(p.trim());
  }
  for (let m; (m = end.exec(first)) && m[1].includes(" "); first = m[1]) note(m[2]);
  const [house = "", ...rest] = first.replace(/\s+/g, " ").trim().split(" ");
  return { house: /\d/.test(house) ? number(house) : "", street: street(rest), borough, zip };
}
export const title = (s: string) => s.toLowerCase().replace(/(^|[\s-])[a-z]/g, (c) => c.toUpperCase());

export function match(line: string, found: Found[]): Match {
  const want = typed(line), picks = new Map<string, Choice>();
  if (!want.house || !want.street) return { status: "none" };
  for (const f of found) {
    if (number(f.house) !== want.house || street(plain(f.street).split(" ")) !== want.street) continue;
    if ((want.borough && plain(f.borough) !== want.borough && BOROUGHS[+f.bbl[0] - 1] !== want.borough) || (want.zip && f.zip !== want.zip) || picks.has(f.bbl)) continue;
    picks.set(f.bbl, { bbl: f.bbl, ...(f.bin && { bin: f.bin }), label: `${title(`${f.house} ${want.street}`)}, ${f.borough} ${f.zip}`.trim() });
  }
  const choices = [...picks.values()];
  return choices.length === 1 ? { status: "one", ...choices[0] } : choices.length ? { status: "many", choices } : { status: "none" };
}

export function splitLines(text: string, limit: number) {
  const seen = new Set<string>(), all = text.split(/\r?\n/).map((s) => s.trim().slice(0, 120)).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
  return { lines: all.slice(0, limit), left: Math.max(0, all.length - limit) };
}
