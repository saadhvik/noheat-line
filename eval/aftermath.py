"""How the city closed the February 8 heat complaints, and which buildings complained again.

    uv run python eval/aftermath.py        # writes site/data/aftermath.json; no addresses are kept
"""
import json
import ssl
from bisect import bisect_right
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path

import httpx
import truststore

from noheat.ingest import _get, fetch

HEAT = "major_category='HEAT/HOT WATER'"
WEEK = timedelta(days=7)
# First match wins. The words are the city's own closing texts.
OUTCOMES = [("violation", "Inspected, violation issued now or earlier", ("violation was issued", "Violations were issued", "Violations were previously issued")),
            ("no_violation", "Inspected, no violation found", ("did not violate",)),
            ("no_entry", "Inspectors could not get in or finish", ("not able to gain access", "unable to complete the inspection")),
            ("occupant", "Someone in the building confirmed heat was back", ("occupant of the building confirmed",)),
            ("tenant", "The city contacted a tenant, who said it was fixed", ("contacted a tenant in the building and verified",)),
            ("phone", "Someone at the phone number on file said it was fixed", ("called the telephone number on file",))]
T = datetime.fromisoformat


def outcome(r) -> str:
    text = r.get("status_description", "")
    return next((k for k, _, words in OUTCOMES if any(w in text for w in words)), "open_or_other")


def main() -> None:
    with httpx.Client(verify=truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT), timeout=90) as c:
        rows = fetch(c, "ygpa-z7cr", "problem_id,complaint_id,building_id,received_date,complaint_status,"
                     "complaint_status_date,status_description",
                     f"{HEAT} and received_date>='2026-02-08T00:00:00' and received_date<'2026-04-08T00:00:00'", "problem_id")
        zips = _get(c, "erm2-nwe9", select="incident_zip as zip,borough,count(*) as n", group="zip,borough", order="n desc", limit=300,
                    where="complaint_type='HEAT/HOT WATER' and created_date between '2026-02-08T00:00:00' and '2026-02-08T23:59:59'")
        people = _get(c, "xywu-7bv9", limit=10)
    day = [r for r in rows if r["received_date"] < "2026-02-09"]
    kinds = Counter(outcome(r) for r in day)
    shared = sum("status is for the initial complaint" in r.get("status_description", "") for r in day)

    # A building counts once: did anyone report heat again within 7 days after any of its Feb 8 complaints was closed?
    calls = defaultdict(list)
    for r in rows:
        calls[r["building_id"]].append(T(r["received_date"]))
    for v in calls.values():
        v.sort()
    closings = defaultdict(set)
    late = 0
    for r in day:
        if r["complaint_status"] == "CLOSE":
            at = T(r["complaint_status_date"])
            if at + WEEK > T("2026-04-08"):
                late += 1  # we did not download the week after this closing
                continue
            closings[r["building_id"]].add(at)

    def again(b, at):
        i = bisect_right(calls[b], at)
        return i < len(calls[b]) and calls[b][i] <= at + WEEK
    repeat = {b for b, ats in closings.items() if any(again(b, at) for at in ats)}
    slow = {b for b, ats in closings.items() if any(at < x <= at + WEEK for at in ats for x in calls[b])}
    assert repeat == slow, "two ways of counting disagree"
    out = {"problems": len(day), "complaints": len({r["complaint_id"] for r in day}), "buildings": len({r["building_id"] for r in day}),
           "copied_from_first": shared, "outcomes": [[label, kinds[k]] for k, label, _ in OUTCOMES] + [["Still open, or something else", kinds["open_or_other"]]],
           "closed_buildings": len(closings), "again_within_7_days": len(repeat), "closings_too_late_to_follow": late,
           "zips": [[z.get("zip"), z["borough"].title(), int(z["n"])] for z in zips]}
    assert sum(n for _, n in out["outcomes"]) == len(day)
    Path("site/data/aftermath.json").write_text(json.dumps(out, separators=(",", ":")))
    print(json.dumps({**out, "zips": [len(zips), sum(int(z["n"]) for z in zips), out["zips"][:6]]}, indent=1))
    print([{k: v for k, v in p.items() if k in ("borough", "_2020")} for p in people])


main()
