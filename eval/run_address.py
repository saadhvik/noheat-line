"""Look up every address from the city's real complaints and compare with the city's own building id.

    uv run python eval/run_address.py               # 2026-02-08, the day the matcher was tuned on
    uv run python eval/run_address.py 2026-01-24    # any other day, fetched fresh
"""
import json
import random
import ssl
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
import truststore

from noheat import db
from noheat.address import _SUFFIX, match, norm_street
from noheat.ingest import fetch


def other_day(day: str) -> list[tuple]:
    with httpx.Client(verify=truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT), timeout=90) as c:
        got = fetch(c, "ygpa-z7cr", "building_id,house_number,street_name,borough",
                    f"major_category='HEAT/HOT WATER' and received_date between '{day}T00:00:00' and '{day}T23:59:59'",
                    "problem_id")
    return sorted({int(r["building_id"]): (int(r["building_id"]), r["house_number"], r["street_name"], r["borough"].upper())
                   for r in got if r.get("house_number") and r.get("street_name")}.values())


def main() -> None:
    day = sys.argv[1] if len(sys.argv) > 1 else "2026-02-08"
    pool = db.pool(6)
    with pool.connection() as c:
        rows = c.execute("""select distinct on (building_id) building_id, house, street, borough from complaint
                            where house is not null and street is not null order by building_id""").fetchall()
        if day != "2026-02-08":
            rows = other_day(day)
        same = {}
        for i, b, lo, st in c.execute("select building_id, borough, house_lo||'~'||house_hi, street from building"):
            same.setdefault((b, lo, st), set()).add(i)
        alias = {i: s for s in same.values() for i in s}  # one address can hold several registered buildings
    unknown = [r for r in rows if r[0] not in alias]
    known = [r for r in rows if r[0] in alias]

    def one(job):
        way, (bid, house, street, borough) = job
        st = _SUFFIX.sub("", norm_street(street)) if way == "no Street/Avenue" else street
        t = time.perf_counter()
        with pool.connection() as c:
            m = match(c, house, st, None if way == "no borough" else borough)
        ms = (time.perf_counter() - t) * 1000
        right = any(x.id in alias.get(bid, ()) for x in m.candidates)
        return way, "right" if m.status == "one" and right else f"asks, right one offered={right}" if m.status == "several" \
            else "not found" if m.status == "none" else "WRONG", ms, (house, street, borough)

    out = {"day": day, "buildings_complained_about": len(rows), "in_register": len(known), "ways": {}}
    with ThreadPoolExecutor(6) as ex:
        for way in ("full address", "not in register", "no borough", "no Street/Avenue"):
            jobs = unknown if way == "not in register" else known if way != "no Street/Avenue" else random.Random(1).sample(known, 600)  # the slow search
            res = list(ex.map(one, [(way, r) for r in jobs]))
            ms = sorted(r[2] for r in res)
            out["ways"][way] = {"tried": len(res), **Counter(r[1] for r in res), "p50_ms": round(ms[len(ms) // 2]), "p99_ms": round(ms[int(len(ms) * .99)])}
            print(way, out["ways"][way], "\n   wrong e.g.", [r[3] for r in res if r[1] == "WRONG"][:4], "\n   missing e.g.", [r[3] for r in res if r[1] == "not found"][:4], flush=True)
    print(len(rows), "buildings,", len(known), "in the register")
    Path(f"reports/address_{day}.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
