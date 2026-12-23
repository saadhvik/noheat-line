"""Record what happened to every call in the busiest hour, one outage at a time, for the website.

    uv run python eval/record.py            # six runs, about 30 minutes; writes site/data/runs.json

Same calls and same senders as replay.py, but only one thing breaks per run, so each recording shows one cause.
Clears the incident, report, outbox and fake.* tables first.
"""
import asyncio
import json
import subprocess
import sys
import time
from pathlib import Path

import httpx
import replay as R

from noheat import address as A
from noheat import db, tickets
from noheat.triage import EMERGENCY

R.RUN_S = 210.0
BREAK_AT, FIX_AT = 70.0, 140.0  # seconds into the run
OUT = Path("site/data/runs.json")


async def ready(c):
    for _ in range(600):
        try:
            if (await c.get("http://127.0.0.1:5678/healthz/readiness", timeout=2)).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        await asyncio.sleep(0.5)
    raise RuntimeError("n8n did not come back")


async def run(pool, places, mode: str, outage: str) -> dict:
    with pool.connection() as c:
        c.execute("truncate incident, report, outbox, fake.crm, fake.page, fake.alert restart identity cascade")
    calls, sent = R.load(pool), {}
    client = httpx.AsyncClient(timeout=5, limits=httpx.Limits(max_connections=60))
    calm = {"crm_error": 0.0, "crm_lost_reply": 0.0, "pager_error": 0.0, "crm_down": False}
    await ready(client)
    (await client.post(f"{R.SERVICES}/faults", json=calm)).raise_for_status()
    start, start_wall = time.monotonic() + 1, time.time() + 1
    window = []

    async def breaks():
        if outage == "none":
            return
        await asyncio.sleep(start + BREAK_AT - time.monotonic())
        window.append(round(time.monotonic() - start, 1))
        if outage == "crm":
            await client.post(f"{R.SERVICES}/faults", json={"crm_down": True})
            await asyncio.sleep(start + FIX_AT - time.monotonic())
            await client.post(f"{R.SERVICES}/faults", json={"crm_down": False})
        else:
            for verb in ("kill", "start"):
                if verb == "start":  # stay down as long as the other outage; then add however long n8n needs
                    await asyncio.sleep(start + FIX_AT - time.monotonic())
                await asyncio.to_thread(subprocess.run, ["docker", verb, "noheat-n8n-1"], check=True, capture_output=True)
            await ready(client)
        window.append(round(time.monotonic() - start, 1))

    def save(x):
        with pool.connection() as c:
            m = A.match(c, x["house"], x["street"], x["boro"])
            b = m.candidates[0] if m.status == "one" else None
            tickets.report(c, x["id"], b.id if b else None, "-", None, x["facts"], x["d"])

    async def one(x):
        await asyncio.sleep(max(0, start + R.when(x["at"]) - time.monotonic()))
        sent[x["id"]] = time.time()
        if mode == "hardened":
            return await asyncio.to_thread(save, x)
        try:
            await client.post(f"{R.N8N}/noheat-naive", json={
                "key": x["id"], "incident_id": x["id"], "kind": "opened", "level": x["d"].level, "address": "-",
                "page": x["d"].level <= EMERGENCY})
        except httpx.HTTPError:
            pass  # the simple version has nowhere to keep the call

    worker = tickets.Worker(pool, f"{R.N8N}/noheat", R.SERVICES, base_s=1, cap_s=15, bypass_after_s=15,
                            escalate_after_s=1e6, parallel=16, timeout_s=30)
    job = asyncio.create_task(worker.run()) if mode == "hardened" else None
    await asyncio.gather(breaks(), *(one(x) for x in calls))

    def count(q):
        with pool.connection() as c:
            return c.execute(q).fetchone()[0]
    if job:
        end = time.monotonic() + 180
        while count("select count(*) from outbox where status='pending'") and time.monotonic() < end:
            await asyncio.sleep(1)
        worker.stop.set()
        await job
    else:
        n = -1
        while (m := count("select (select count(*) from fake.crm)+(select count(*) from fake.page)")) != n:
            n = m
            await asyncio.sleep(12)
    await client.aclose()

    key = "key" if mode == "naive" else "incident_id"
    with pool.connection() as c:
        first = {t: dict(c.execute(f"select body->>'{key}', extract(epoch from min(at))::float from fake.{t} group by 1").fetchall())
                 for t in ("crm", "page")}
        copies = c.execute("select count(*) from fake.crm").fetchone()[0] - len(first["crm"])
        where = dict(c.execute("select call_id, incident_id::text from report").fetchall())
        c.execute("update incident set closed_at=now() where closed_at is null")
    rows, hidden = [], 0
    for x in calls:
        k = x["id"] if mode == "naive" else where.get(x["id"])
        at = {t: max(first[t][k], sent[x["id"]]) - start_wall if k in first[t] else None for t in first}
        urgent = x["d"].level <= EMERGENCY
        spot = places.get(x["id"][4:])
        hidden += spot is None
        rows.append([round(sent[x["id"]] - start_wall, 1), *(spot or (None, None)), int(urgent),
                     *(None if at[t] is None or (t == "page" and not urgent) else round(at[t], 1) for t in ("crm", "page"))])
    out = {"outage": window, "calls": len(rows), "emergencies": sum(r[3] for r in rows), "without_place": hidden,
           "no_ticket": sum(r[4] is None for r in rows), "not_paged": sum(r[3] and r[5] is None for r in rows),
           "extra_tickets": copies, "rows": rows}
    print(mode, outage, {k: v for k, v in out.items() if k != "rows"}, flush=True)
    return out


async def main() -> None:
    pool = db.pool(24)
    with pool.connection() as c:
        hour = c.execute("""select extract(hour from received)::int h from complaint where received >= '2026-02-08'
                            and received < '2026-02-09' group by 1 order by count(distinct complaint_id) desc limit 1""").fetchone()[0]
    R.HOURS = (hour, hour + 1)
    places = {k: tuple(v) for k, v in json.loads(Path("data/places.json").read_text()).items()}
    out = {"hour": hour, "run_s": R.RUN_S, "columns": ["called_s", "lon", "lat", "emergency", "ticket_s", "page_s"], "runs": {}}
    if OUT.exists():  # one run at a time, so a busy computer only costs the run it spoiled
        out["runs"] = json.loads(OUT.read_text())["runs"]
    for name in sys.argv[1:] or [f"{o}-{m}" for o in ("none", "crm", "n8n") for m in ("naive", "hardened")]:
        outage, mode = name.split("-")
        out["runs"][name] = await run(pool, places, mode, outage)
        OUT.write_text(json.dumps(out, separators=(",", ":")))


if __name__ == "__main__":
    asyncio.run(main())
