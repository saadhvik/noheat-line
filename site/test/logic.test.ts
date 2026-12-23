import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanQuery, isBbl, seasonStart, urls } from "../lib/city.ts";
import { fit } from "../lib/geo.ts";
import { clock, countUpTo, lastEvent, type Row, stateAt, tally } from "../lib/playback.ts";

test("a call waits, then has a ticket or is lost", () => {
  const ok: Row = [10, 0, 0, 1, 12, 11], gone: Row = [10, 0, 0, 1, null, null];
  assert.deepEqual([9, 10, 12].map((t) => stateAt(ok, t)), ["ahead", "waiting", "ticket"]);
  assert.deepEqual([9, 14.9, 15].map((t) => stateAt(gone, t)), ["ahead", "waiting", "lost"]);
  assert.deepEqual(tally([ok, gone], 20), { calls: 2, ticket: 1, waiting: 0, lost: 1, unpaged: 1 });
  assert.equal(lastEvent([ok, gone]), 15);
});
test("a call that is not an emergency is never counted as unpaged", () =>
  assert.equal(tally([[1, 0, 0, 0, 2, null]], 99).unpaged, 0));
test("counting and the clock", () => {
  assert.deepEqual([0, 5, 6, 99].map((t) => countUpTo([1, 5, 5, 9], t)), [0, 3, 3, 4]);
  assert.deepEqual([clock(0), clock(43200), clock(86400)].map((c) => c.time + c.half), ["12:00am", "12:00pm", "11:59pm"]);
});
test("the city fits inside its box", () => {
  const f = fit(100, 50, 600, 400);
  for (const [lon, lat] of [[-74.262, 40.49], [-73.695, 40.92]]) {
    const x = f.ox + lon * f.sx, y = f.oy + lat * f.sy;
    assert.ok(x >= 99.9 && x <= 700.1 && y >= 49.9 && y <= 450.1);
  }
});
test("nothing typed can reach the query", () => {
  assert.equal(cleanQuery("12 Main') or 1=1;--<b>"), "12 Main' or 11--b");
  for (const s of [null, "", "0008350041", "1008350041'", "10083500411", "1' or '1"]) assert.equal(isBbl(s), false);
  assert.ok(isBbl("1008350041"));
  assert.match(decodeURIComponent(urls("1008350041", "2026-12-22").violations), /block='835'\+and\+lot='41'/);
});
test("heat season", () => {
  assert.deepEqual(["2026-12-22", "2027-03-01", "2027-07-01"].map(seasonStart), ["2026-10-01", "2026-10-01", "2026-10-01"]);
});
