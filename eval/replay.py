"""Replay the worst morning of last winter through both versions, with the same things breaking.

    uv run python eval/replay.py naive
    uv run python eval/replay.py hardened

Real: every complaint's time, address, problem and scope (HPD), and the hourly weather.
Injected by this script: the outages below. The three busiest hours are squeezed into ten minutes; waits are real seconds.
Squeezing the whole day into four minutes was 25 calls a second, which only tested this laptop.
Clears the incident, report, outbox and fake.* tables first.
"""
import asyncio
import json
import random
import statistics as st
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

import httpx

from noheat import address as A
from noheat import db, tickets
from noheat.triage import EMERGENCY, Facts, triage

HOURS = (8, 11)
RUN_S = 600.0
FAULTS = {"crm_error": 0.10, "crm_lost_reply": 0.03, "pager_error": 0.05, "hang_s": 6.0}
CRM_DOWN = (8.5, 9)  # hours of the day
N8N_KILLED_AT = 10
SENT_TWICE = 0.05
PROBLEM = {"NO HEAT": "no_heat", "NO HOT WATER": "no_hot_water", "NO HEAT AND NO HOT WATER": "both"}
SERVICES, N8N = "http://127.0.0.1:8091", "http://127.0.0.1:5678/webhook"


def load(pool):
    weather = json.loads(Path("data/weather_2026-02-08.json").read_text())
    temp = {datetime.fromisoformat(t).hour: f for t, f in zip(weather["time"], weather["temperature_2m"], strict=True)}
    with pool.connection() as c:
        rows = c.execute("""select complaint_id, min(received), min(building_id), min(house), min(street), min(borough),
              min(apartment), bool_or(minor='ENTIRE BUILDING'), array_agg(distinct code)
            from complaint where received >= '2026-02-08'::timestamp + make_interval(hours => %s)
              and received < '2026-02-08'::timestamp + make_interval(hours => %s) group by 1 order by 2""", HOURS).fetchall()
    calls = []
    for cid, at, bid, house, street, boro, apt, whole, codes in rows:
        kinds = {PROBLEM[c] for c in codes}
        f = Facts(problem=kinds.pop() if len(kinds) == 1 else "both", scope="building" if whole else "apartment")
        calls.append({"id": f"hpd-{cid}", "at": at, "truth": bid, "house": house, "street": street, "boro": boro,
                      "apt": None if apt == "BLDG" else apt, "facts": f, "d": triage(f, at, temp[at.hour])})
    return calls


def when(at: datetime) -> float:
    return (at.hour + at.minute / 60 + at.second / 3600 - HOURS[0]) / (HOURS[1] - HOURS[0]) * RUN_S


async def chaos(start: float, log: list) -> None:
    async def until(hour):
        await asyncio.sleep(max(0, start + (hour - HOURS[0]) / (HOURS[1] - HOURS[0]) * RUN_S - time.monotonic()))
    async with httpx.AsyncClient() as c:
        await until(CRM_DOWN[0])
        await c.post(f"{SERVICES}/faults", json={"crm_down": True})
        await until(CRM_DOWN[1])
        await c.post(f"{SERVICES}/faults", json={"crm_down": False})
        await until(N8N_KILLED_AT)
        t = time.monotonic()
        await asyncio.to_thread(subprocess.run, ["docker", "kill", "noheat-n8n-1"], check=True, capture_output=True)
        await asyncio.to_thread(subprocess.run, ["docker", "start", "noheat-n8n-1"], check=True, capture_output=True)
        while True:
            try:
                if (await c.get("http://127.0.0.1:5678/healthz/readiness", timeout=2)).status_code == 200:
                    break
            except httpx.HTTPError:
                pass
            await asyncio.sleep(0.5)
        log.append(round(time.monotonic() - t, 1))


async def main(mode: str) -> None:
    pool = db.pool(24)
    with pool.connection() as c:
        c.execute("truncate incident, report, outbox, fake.crm, fake.page, fake.alert restart identity cascade")
    calls = load(pool)
    rng = random.Random(8)
    waits, sent, failed, wrong, unchecked, down = [], {}, 0, 0, 0, []
    client = httpx.AsyncClient(timeout=5, limits=httpx.Limits(max_connections=60))
    (await client.post(f"{SERVICES}/faults", json={**FAULTS, "crm_down": False})).raise_for_status()

    async def naive(call):
        nonlocal failed
        event = {"key": call["id"], "incident_id": call["id"], "kind": "opened", "level": call["d"].level,
                 "address": f"{call['house']} {call['street']}, {call['boro']}", "page": call["d"].level <= EMERGENCY}
        try:
            (await client.post(f"{N8N}/noheat-naive", json=event)).raise_for_status()
        except httpx.HTTPError:
            failed += 1

    def save(call):
        with pool.connection() as c:
            m = A.match(c, call["house"], call["street"], call["boro"])
            b = m.candidates[0] if m.status == "one" else None
            tickets.report(c, call["id"], b.id if b else None,
                           b.say() if b else f"{call['house']} {call['street']}, {call['boro']}",
                           call["apt"], call["facts"], call["d"])
        return b, call["truth"]

    async def hardened(call):
        nonlocal wrong, unchecked
        b, truth = await asyncio.to_thread(save, call)
        unchecked += b is None
        wrong += b is not None and b.id != truth

    step = {"naive": naive, "hardened": hardened}[mode]

    async def one(call, extra):
        await asyncio.sleep(max(0, start + when(call["at"]) - time.monotonic()))
        t = time.monotonic()
        sent.setdefault(call["id"], time.time())
        await step(call)
        waits.append(time.monotonic() - t)
        if extra:
            await step(call)

    worker = tickets.Worker(pool, f"{N8N}/noheat", SERVICES, base_s=1, cap_s=15, bypass_after_s=15,
                            escalate_after_s=1e6, parallel=16, timeout_s=30)
    start = time.monotonic() + 1
    storm = asyncio.create_task(chaos(start, down))
    run = asyncio.create_task(worker.run()) if mode == "hardened" else None
    await asyncio.gather(*(one(x, rng.random() < SENT_TWICE) for x in calls))
    await storm
    finished = time.monotonic()

    def left():
        with pool.connection() as c:
            return c.execute("select count(*) from outbox where status='pending'").fetchone()[0]
    if run:
        while await asyncio.to_thread(left) and time.monotonic() - finished < 420:
            await asyncio.sleep(1)
        backlog = left()
        worker.stop.set()
        await run
    else:
        backlog = 0
        n = -1
        while True:  # n8n answered long ago; wait until its own queue goes quiet
            with pool.connection() as c:
                m = c.execute("select (select count(*) from fake.crm)+(select count(*) from fake.page)").fetchone()[0]
            if m == n:
                break
            n = m
            await asyncio.sleep(15)
    drain = time.monotonic() - finished

    with pool.connection() as c:
        if mode == "naive":
            crm = dict(c.execute("select body->>'key', count(*) from fake.crm group by 1").fetchall())
            pages = dict(c.execute("select body->>'key', extract(epoch from min(at)) from fake.page group by 1").fetchall())
            where = {x["id"]: x["id"] for x in calls}
        else:
            crm = {int(k): n for k, n in c.execute("select body->>'incident_id', count(*) from fake.crm group by 1")}
            pages = {int(k): t for k, t in c.execute("select body->>'incident_id', extract(epoch from min(at)) from fake.page group by 1")}
            where = dict(c.execute("select call_id, incident_id from report").fetchall())
        total_pages = c.execute("select count(*) from fake.page").fetchone()[0]
        double = c.execute("select count(*) from (select dedup_key, body->>'key' from fake.page group by 1,2 having count(*)>1) x").fetchone()[0]
        via = c.execute("select count(*) from fake.page where body->>'via'='bypass'").fetchone()[0]
        retried = c.execute("select count(*) from outbox where attempts>1").fetchone()[0]
    urgent = [x for x in calls if x["d"].level <= EMERGENCY]
    # One wait per page owed. A neighbour who calls after the page went out would count as zero and flatter this.
    first = {}
    for x in urgent:
        k = where.get(x["id"])
        first[k] = min(first.get(k, float("inf")), sent[x["id"]])
    delay = sorted(max(0, float(pages[k]) - t) for k, t in first.items() if k in pages)
    waits.sort()
    out = {"mode": mode, "calls": len(calls), "emergencies": len(urgent), "buildings": len({x["truth"] for x in calls}),
           "calls_with_no_ticket": sum(where.get(x["id"]) not in crm for x in calls),
           "emergencies_nobody_was_paged_for": sum(where.get(x["id"]) not in pages for x in urgent),
           "tickets": sum(crm.values()), "duplicate_tickets": sum(n - 1 for n in crm.values()),
           "pages": total_pages, "events_paged_twice": double, "pages_sent_around_n8n": via, "events_retried": retried,
           "left_undelivered": backlog, "call_side_errors": failed, "wrong_building": wrong, "address_for_a_person": unchecked,
           "seconds_to_page": {"p50": round(st.median(delay), 1), "p95": round(delay[int(.95 * len(delay))], 1), "max": round(delay[-1], 1)},
           "seconds_caller_waits": {"p50": round(st.median(waits), 3), "p99": round(waits[int(.99 * len(waits))], 3)},
           "n8n_down_s": down, "drain_s": round(drain), "hours": HOURS, "squeezed_into_s": RUN_S,
           "injected": {**FAULTS, "crm_down_hours": CRM_DOWN, "n8n_killed_at_hour": N8N_KILLED_AT, "calls_sent_twice": SENT_TWICE}}
    await client.post(f"{SERVICES}/faults", json=dict.fromkeys(("crm_error", "crm_lost_reply", "pager_error"), 0.0) | {"crm_down": False})
    Path(f"reports/replay_{mode}.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))
    with pool.connection() as c:  # nobody answers these pages; left open they would re-page for half an hour
        c.execute("update incident set closed_at=now() where closed_at is null")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
