"""Load NYC open data into Postgres. Owner and agent names are never downloaded.

    python -m noheat.ingest --day 2026-02-08
"""
import argparse
import json
import ssl
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
import psycopg
import truststore

from .db import URL

BASE = "https://data.cityofnewyork.us/resource"
PAGE = 50_000
# Open class C orders about heat or hot water supply: 666/966 no heat, 670/970/577 no hot water.
HEAT_ORDERS = "'666','966','670','970','577'"


def _get(client: httpx.Client, dataset: str, **query) -> list[dict]:
    for attempt in range(4):
        try:
            r = client.get(f"{BASE}/{dataset}.json", params={f"${k}": v for k, v in query.items()})
            r.raise_for_status()
            return r.json()
        except httpx.HTTPError:
            if attempt == 3:
                raise
            time.sleep(2**attempt)
    raise AssertionError("unreachable")


def fetch(client, dataset: str, select: str, where: str, order: str) -> list[dict]:
    total = int(_get(client, dataset, select="count(*) as n", where=where)[0]["n"])
    with ThreadPoolExecutor(4) as ex:
        pages = ex.map(
            lambda o: _get(client, dataset, select=select, where=where, order=order, limit=PAGE, offset=o),
            range(0, total, PAGE),
        )
        rows = [r for p in pages for r in p]
    if len(rows) != total:
        raise RuntimeError(f"{dataset}: expected {total} rows, got {len(rows)}")
    return rows


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--day", default="2026-02-08", help="complaint day to load for the replay")
    day = ap.parse_args().day
    ctx = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)  # use the Windows certificate store
    with httpx.Client(verify=ctx, timeout=90) as c, ThreadPoolExecutor(3) as ex:
        b = ex.submit(fetch, c, "tesw-yqqr",
                      "buildingid,boro,housenumber,lowhousenumber,highhousenumber,streetname,zip,block,lot,boroid",
                      "buildingid is not null", "registrationid")
        v = ex.submit(fetch, c, "wvxf-dwi5", "violationid,buildingid,class,inspectiondate,novdescription",
                      f"violationstatus='Open' and class='C' and ordernumber in({HEAT_ORDERS})", "violationid")
        p = ex.submit(fetch, c, "ygpa-z7cr",
                      "problem_id,complaint_id,received_date,building_id,borough,house_number,street_name,post_code,"
                      "apartment,minor_category,problem_code,problem_duplicate_flag",
                      f"major_category='HEAT/HOT WATER' and received_date between '{day}T00:00:00' and '{day}T23:59:59'",
                      "problem_id")
        w = ex.submit(lambda: c.get("https://archive-api.open-meteo.com/v1/archive", params={
            "latitude": 40.78, "longitude": -73.97, "start_date": day, "end_date": day, "hourly": "temperature_2m",
            "temperature_unit": "fahrenheit", "timezone": "America/New_York"}).raise_for_status().json())
        buildings, violations, problems, weather = b.result(), v.result(), p.result(), w.result()

    Path("data").mkdir(exist_ok=True)
    Path(f"data/weather_{day}.json").write_text(json.dumps(weather["hourly"]))
    clean = [r for r in buildings if r.get("streetname") and r.get("housenumber")]
    with psycopg.connect(URL) as db, db.cursor() as cur:
        cur.execute("truncate building, street, heat_violation")
        cur.execute("delete from complaint where received::date=%s", (day,))
        cur.executemany(
            "insert into building values(%s,%s,%s,%s,%s,%s,%s) on conflict do nothing",
            [(r["buildingid"], r["boro"], r.get("lowhousenumber") or r["housenumber"],
              r.get("highhousenumber") or r["housenumber"], " ".join(r["streetname"].upper().split()), r.get("zip"),
              f"{r['boroid']}{int(r.get('block', 0)):05d}{int(r.get('lot', 0)):04d}") for r in clean])
        cur.execute("insert into street select distinct borough, street from building")
        cur.executemany("insert into heat_violation values(%s,%s,%s,%s,%s) on conflict do nothing",
                        [(r["violationid"], r["buildingid"], r["class"], r.get("inspectiondate"),
                          r.get("novdescription")) for r in violations])
        cur.executemany("insert into complaint values(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) on conflict do nothing",
                        [(r["problem_id"], r["complaint_id"], r["received_date"], r["building_id"], r.get("borough"),
                          r.get("house_number"), " ".join((r.get("street_name") or "").split()), r.get("post_code"),
                          r.get("apartment"), r.get("minor_category"), r.get("problem_code"),
                          r.get("problem_duplicate_flag") == "Y") for r in problems])
        for t in ("building", "street", "heat_violation", "complaint"):
            print(t, cur.execute(f"select count(*) from {t}").fetchone()[0])
    print("skipped buildings with no address:", len(buildings) - len(clean))


if __name__ == "__main__":
    main()
