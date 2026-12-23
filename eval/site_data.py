"""Download the map data for the website. Positions are rounded to about 100 metres.

    uv run --with shapely python eval/site_data.py
"""
import json
import ssl
from pathlib import Path

import httpx
import truststore
from shapely.geometry import shape

from noheat.ingest import fetch

DAY = "between '2026-02-08T00:00:00' and '2026-02-08T23:59:59'"


def spot(r):
    return [round(float(r["longitude"]), 3), round(float(r["latitude"]), 3)] if r.get("latitude") else None


with httpx.Client(verify=truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT), timeout=90) as c:
    hpd = fetch(c, "ygpa-z7cr", "complaint_id,latitude,longitude", f"received_date {DAY}", "problem_id")
    Path("data/places.json").write_text(json.dumps({r["complaint_id"]: spot(r) for r in hpd if spot(r)}))
    day = fetch(c, "erm2-nwe9", "created_date,latitude,longitude,borough",
                f"complaint_type='HEAT/HOT WATER' and created_date {DAY}", "created_date,unique_key")
    points = []
    for r in day:
        h, m, s = r["created_date"][11:19].split(":")
        if p := spot(r):
            points.append([int(h) * 3600 + int(m) * 60 + int(s), *p])
    w = json.loads(Path("data/weather_2026-02-08.json").read_text())
    boroughs = {}
    for r in day:
        boroughs[r.get("borough", "Unspecified")] = boroughs.get(r.get("borough", "Unspecified"), 0) + 1
    out = {"day": "2026-02-08", "total": len(day), "placed": len(points), "boroughs": boroughs,
           "temperature_f": w["temperature_2m"], "points": points}
    Path("site/data/storm.json").write_text(json.dumps(out, separators=(",", ":")))
    print(len(hpd), {k: v for k, v in out.items() if k != "points"})
    # Borough outlines, simplified to about 60 metres; islets under 0.05 sq km are dropped.
    land = []
    for f in c.get("https://data.cityofnewyork.us/resource/gthc-hcne.geojson").raise_for_status().json()["features"]:
        for poly in shape(f["geometry"]).simplify(0.0006).geoms:
            if poly.area > 0.05 / (111.3 * 84.4):
                land.append([[round(x, 4), round(y, 4)] for x, y in poly.exterior.coords])
    Path("site/data/land.json").write_text(json.dumps(land, separators=(",", ":")))
    print("outlines", len(land), "points", sum(map(len, land)))
