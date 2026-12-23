import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { atRisk } from "../lib/estimate.ts";
import { judge, legalMinimumAt, requestText, type Reading } from "../lib/heat.ts";
import { changes, csv, rank, type Line } from "../lib/list.ts";
import { type Found, match, splitLines, typed } from "../lib/match.ts";
import { score } from "../lib/score.ts";

const f = (name: string, borough: string, zip: string, bbl: string): Found => {
  const [house, ...street] = name.split(" ");
  return { house, street: street.join(" "), borough, zip, bbl };
};
// Real answers from the city's address search on 2026-12-22.
const CONCOURSE = [f("1520 GRAND CONCOURSE", "Bronx", "10457", "2028210010"), f("1520 GD CONCOURSE", "Bronx", "10457", "2028210010"), f("206 GRAND CONCOURSE", "Bronx", "10451", "2023410006")];
const BROADWAY = [f("100 B'WAY", "Manhattan", "10005", "1000460003"), f("100 BROADWAY", "Brooklyn", "11249", "3021310001"), f("100 BWAY EAST", "Brooklyn", "11249", "3021310001")];
const E14 = [f("234 EAST 14 STREET", "Manhattan", "10003", "1004690025"), f("234 EAST 14 STREET", "Brooklyn", "11226", "3051440007"), f("234 14 STREET", "Brooklyn", "11215", "3010410029"), f("234 WEST 14 STREET", "Manhattan", "10011", "1006180015")];
const bbls = (line: string, found: Found[]) => { const m = match(line, found); return m.status === "one" ? [m.bbl] : m.status === "many" ? m.choices.map((c) => c.bbl) : []; };

test("an exact address is accepted, whatever spelling or apartment follows it", () => {
  for (const s of ["1520 Grand Concourse, Bronx", "1520 grand concourse", "1520 Grand Concourse Apt 4B Bronx NY 10457", "1520 Grand Concourse #4B, Bronx, New York 10457"])
    assert.deepEqual(bbls(s, CONCOURSE), ["2028210010"], s);
});
test("a house number the city does not know is never swapped for a nearby one", () => {
  assert.equal(match("9999 Grand Concourse Bronx", CONCOURSE).status, "none");
});
test("East is never taken for West, or for no direction", () => {
  assert.deepEqual(bbls("234 east 14th street manhattan", E14), ["1004690025"]);
  assert.deepEqual(bbls("234 W 14 St", E14), ["1006180015"]);
  assert.deepEqual(bbls("234 14th St", E14), ["3010410029"]);
});
test("an address in two boroughs is a question, not a guess", () => {
  assert.deepEqual(bbls("100 Broadway", BROADWAY), ["1000460003", "3021310001"]);
  assert.deepEqual(bbls("100 Broadway, Brooklyn", BROADWAY), ["3021310001"]);
  assert.deepEqual(bbls("100 Broadway, New York, NY 10005", BROADWAY), ["1000460003"]);
});
test("choices are named with the full street name", () => {
  const m = match("100 Bway", BROADWAY);
  assert.deepEqual(m.status === "many" && m.choices.map((c) => c.label), ["100 Broadway, Manhattan 10005", "100 Broadway, Brooklyn 11249"]);
});
test("the wrong borough or ZIP is not a match", () => {
  assert.equal(match("1520 Grand Concourse, Queens", CONCOURSE).status, "none");
  assert.equal(match("1520 Grand Concourse 11201", CONCOURSE).status, "none");
});
test("street names that contain a borough or a state are kept whole", () => {
  assert.equal(typed("123 New York Avenue, Brooklyn").street, "NEW YORK AVENUE");
  assert.equal(typed("88-10 Queens Blvd, Queens").street, "QUEENS BOULEVARD");
  assert.deepEqual(bbls("41-25 kissena blvd queens", [f("41-25 KISSENA BOULEVARD", "Queens", "11355", "4050447501")]), ["4050447501"]);
  assert.deepEqual(bbls("4125 Kissena Blvd, Queens", [f("41-25 KISSENA BOULEVARD", "Queens", "11355", "4050447501")]), ["4050447501"]);
});
test("St means Saint before a name and Street after one", () => {
  assert.deepEqual(bbls("12 St Marks Pl, Manhattan", [f("12 SAINT MARK'S PLACE", "Manhattan", "10003", "1004630015"), f("12 ST MARKS PLACE", "Brooklyn", "11217", "3003950006")]), ["1004630015"]);
});
test("a pasted list is cleaned: blanks and repeats go, the limit is reported", () => {
  assert.deepEqual(splitLines(" 1 A St \n\n1 a st\r\n2 B St\n", 50), { lines: ["1 A St", "2 B St"], left: 0 });
  assert.deepEqual(splitLines("1 A\n2 B\n3 C", 2), { lines: ["1 A", "2 B"], left: 1 });
});

const line = (label: string, week: number, violations: number, season = week): Line => ({ typed: label, bbl: label, label, week, season, violations, oldest: null, latest: null });
test("newest trouble comes first, then open violations", () =>
  assert.deepEqual(rank([line("a", 0, 9), line("b", 2, 0), line("c", 2, 1), line("d", 0, 0, 5)]).map((l) => l.label), ["c", "b", "a", "d"]));
test("changes since last time", () => {
  assert.deepEqual(changes([line("a", 1, 2, 5), line("b", 0, 0)], { a: { violations: 1, season: 3 } }), { a: { violations: 1, season: 2 } });
  assert.deepEqual(changes([line("a", 0, 0, 0)], { a: { violations: 1, season: 3 } }), { a: { violations: -1, season: -3 } });
});
test("a spreadsheet cannot be made to run a pasted formula", () => {
  const out = csv([{ ...line("x", 0, 0), typed: '=HYPERLINK("http://bad")', label: 'A "B", C' }], []);
  assert.match(out, /"'=HYPERLINK\(""http:\/\/bad""\)"/);
  assert.match(out, /"A ""B"", C"/);
  assert.match(csv([], [{ typed: "9999 Nowhere", why: "No match" }]), /"9999 Nowhere","No match"/);
});

test("the legal minimum matches the phone agent's own rules, hour by hour", () => {
  const rows: [string, number | null, number | null][] = JSON.parse(readFileSync(new URL("./legal.json", import.meta.url), "utf8"));
  assert.ok(rows.length > 200);
  for (const [at, outside, need] of rows) assert.equal(legalMinimumAt(at, outside), need, `${at} ${outside}`);
});
const read = (at: string, inside: number, outside: number | null): Reading => ({ at, inside, outside });
test("a room reading is judged, and an unknown outside temperature is not", () => {
  assert.deepEqual(judge(read("2026-12-22T08:00", 61, 30)), { need: 68, short: 7, verdict: "below" });
  assert.deepEqual(judge(read("2026-12-22T08:00", 68, 30)), { need: 68, short: 0, verdict: "ok" });
  assert.deepEqual(judge(read("2026-12-22T12:00", 60, 55)), { need: null, short: 0, verdict: "none" });
  assert.deepEqual(judge(read("2026-07-22T12:00", 60, 50)), { need: null, short: 0, verdict: "none" });
  assert.deepEqual(judge(read("2026-12-22T12:00", 60, null)), { need: null, short: 0, verdict: "unknown" });
  assert.deepEqual(judge(read("2026-12-22T23:00", 61, null)), { need: 62, short: 1, verdict: "below" });
});
test("the 311 text only states readings that were below the minimum", () => {
  const t = requestText("12 Main St, apt 3", [read("2026-12-21T08:00", 61, 30), read("2026-12-22T08:00", 70, 30)]);
  assert.match(t, /12 Main St, apt 3/); assert.match(t, /61°F/); assert.match(t, /68°F/); assert.doesNotMatch(t, /70°F/);
  assert.equal(requestText("x", [read("2026-12-22T08:00", 70, 30)]), "");
});

test("calls at risk while something is down", () => {
  assert.equal(atRisk(60, 30), 30); assert.equal(atRisk(490, 20), 163); assert.equal(atRisk(-5, 10), 0); assert.equal(atRisk(NaN, 10), 0);
});
const storm = [{ id: "1", at: 0, emergency: true }, { id: "2", at: 10, emergency: true }, { id: "3", at: 20, emergency: false }];
test("an agent is scored on lost calls, unpaged emergencies, copies and waiting", () => {
  const r = score(storm, "id,event,at_s\n1,ticket,5\n1,ticket,6\n1,page,4\n3,ticket,21\n");
  assert.deepEqual(r, { ok: true, calls: 3, emergencies: 2, noTicket: 1, unpaged: 1, copies: 1, pageP50: 4, pageMax: 4 });
});
test("a results file that cannot be scored says why", () => {
  assert.deepEqual(score(storm, "hello"), { ok: false, why: "The first line must be id,event,at_s." });
  assert.deepEqual(score(storm, "id,event,at_s\n9,ticket,5"), { ok: false, why: "Line 2: there is no call 9." });
  assert.deepEqual(score(storm, "id,event,at_s\n1,ticket,soon"), { ok: false, why: "Line 2: the time must be a number of seconds." });
  assert.deepEqual(score(storm, "id,event,at_s\n2,page,3"), { ok: false, why: "Line 2: this happens before call 2 came in." });
  assert.deepEqual(score(storm, "id,event,at_s\n2,email,30"), { ok: false, why: "Line 2: the event must be ticket or page." });
});

import { limiter } from "../lib/limit.ts";
import { listUrls, outcome, timelineUrls } from "../lib/city.ts";
test("one visitor cannot flood the city's servers", () => {
  const allow = limiter(2, 1000);
  assert.deepEqual([allow("a", 0), allow("a", 1), allow("a", 2), allow("b", 2), allow("a", 1001)], [true, true, false, true, true]);
});
test("list and timeline queries hold only checked lot numbers, and never ask for an apartment", () => {
  assert.throws(() => listUrls(["1008350041", "1' or '1"], "2026-12-22"));
  const all = [...Object.values(listUrls(["1008350041", "2028210010"], "2026-12-22")), ...Object.values(timelineUrls("1008350041", "2026-12-22"))].map((u) => decodeURIComponent(u));
  for (const u of all) assert.doesNotMatch(u, /apartment|novdescription|owner/i);
  assert.match(all[1], /received_date>='2026-12-15'/);
});
test("closing texts are grouped the way the study groups them", () => {
  assert.equal(outcome("HPD inspected this condition so the complaint has been closed. Violations were issued. The law"), "Inspected, violation issued");
  assert.equal(outcome("was not able to gain access to your apartment to inspect. However, a violation was issued."), "Inspected, violation issued");
  assert.equal(outcome("was not able to gain access to your apartment or others"), "Inspectors could not get in");
  assert.equal(outcome("something new"), "");
});

import { remember } from "../lib/list.ts";
test("checking twice in one morning still shows what changed overnight", () => {
  const mon = remember(null, "2026-12-21", [line("a", 0, 0, 3)], "a"), tue = remember(mon, "2026-12-22", [line("a", 1, 0, 4)], "a"), again = remember(tue, "2026-12-22", [line("a", 1, 0, 4)], "a");
  assert.equal(mon.base, undefined);
  for (const s of [tue, again]) assert.deepEqual([s.base?.on, changes([line("a", 1, 0, 4)], s.base!.seen)], ["2026-12-21", { a: { violations: 0, season: 1 } }]);
});

import { timeline } from "../lib/timeline.ts";
test("one line per day, newest first, with each outcome named once", () => {
  const text = "did not violate the housing laws";
  assert.deepEqual(timeline([{ at: "2026-01-02T08:00", text }, { at: "2026-01-02T09:00", text }, { at: "2026-02-01T09:00" }], [{ at: "2026-01-02T00:00", status: "Close", n: "2" }]), [
    { day: "2026-02-01", complaints: 1, how: [], open: 0, closed: 0 },
    { day: "2026-01-02", complaints: 2, how: ["Inspected, no violation found"], open: 0, closed: 2 }]);
});
test("only a real apartment or suite is dropped, not a street that starts like one", () => {
  for (const s of ["STERLING PLACE", "STEINWAY STREET", "UNITED NATIONS PLAZA", "ROOSEVELT AVENUE"]) assert.equal(typed(`281 ${s}`).street, s);
  for (const s of ["Apt 4B", "apt4b", "Suite 5", "STE 200", "Unit C", "Rm 12", "2nd Fl"]) assert.equal(typed(`281 Sterling Place ${s}`).street, "STERLING PLACE", s);
});
test("Marble Hill is in Manhattan by law, though the city's search calls it the Bronx", () => {
  const found = [f("16 MARBLE HILL AVENUE", "Bronx", "10463", "1022150535")];
  for (const b of ["Manhattan", "Bronx"]) assert.deepEqual(bbls(`16 Marble Hill Ave, ${b}`, found), ["1022150535"]);
  assert.equal(match("16 Marble Hill Ave, Queens", found).status, "none");
});

import { housingLot, registerUrl } from "../lib/city.ts";
test("a condo is looked up under the lot the housing records use", () => {
  const rows = [{ bin: "3425932", boroid: "3", block: "2378", lot: "7503" }, { bin: "2", boroid: "1", block: "1", lot: "2" }, { bin: "2", boroid: "1", block: "1", lot: "3" }];
  assert.equal(housingLot("3023780030", "3425932", rows), "3023787503");
  assert.equal(housingLot("1000010003", "2", rows), "1000010003"); // several lots: keep the one we were given if it is there
  assert.equal(housingLot("1000010009", "9", rows), "1000010009"); // not in the register
});
test("placeholder and malformed building numbers are never asked about", () => {
  assert.equal(registerUrl(["3000000", "1'", ""]), null);
  assert.match(decodeURIComponent(registerUrl(["3425932", "x"])!), /bin\+in\('3425932'\)|bin in\('3425932'\)/);
});
