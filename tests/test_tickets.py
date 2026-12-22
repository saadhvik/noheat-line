import asyncio
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
import psycopg
import pytest
from psycopg_pool import ConnectionPool

from noheat import tickets as T
from noheat.db import URL
from noheat.triage import Decision, Facts

TEST_URL = os.environ.get("TEST_DATABASE_URL", URL.rsplit("/", 1)[0] + "/noheat_test")
FACTS = Facts("no_heat", "building")


@pytest.fixture(scope="module")
def pool():
    with psycopg.connect(URL, autocommit=True) as c:  # a separate database: tests never touch loaded data
        c.execute("drop database if exists noheat_test with (force)")
        c.execute("create database noheat_test")
    with psycopg.connect(TEST_URL, autocommit=True) as c:
        c.execute((Path(__file__).parent.parent / "db/init.sql").read_text())
    with ConnectionPool(TEST_URL, min_size=1, max_size=20) as p:
        yield p


@pytest.fixture(autouse=True)
def clean(pool):
    with pool.connection() as c:
        c.execute("truncate incident, report, outbox restart identity cascade")


def call(pool, cid, level=1, building=5):
    with pool.connection() as c:
        return T.report(c, cid, building, "1 Test Street", "4B", FACTS, Decision(level, ["why"]))


def rows(pool, q):
    with pool.connection() as c:
        return c.execute(q).fetchall()


def test_same_call_twice_is_one_report(pool):
    a, b = call(pool, "c1"), call(pool, "c1")
    assert a.incident_id == b.incident_id and b.repeat_call
    assert rows(pool, "select count(*) from report") == [(1,)] and rows(pool, "select count(*) from outbox") == [(1,)]


def test_neighbours_at_the_same_moment_share_one_incident(pool):
    with ThreadPoolExecutor(20) as ex:
        got = list(ex.map(lambda i: call(pool, f"n{i}"), range(40)))
    assert len({g.incident_id for g in got}) == 1 and sum(g.new_incident for g in got) == 1
    assert rows(pool, "select count(*) from report") == [(40,)]
    assert rows(pool, "select count(*) from outbox where (payload->>'page')::bool") == [(1,)]


def test_worse_call_raises_level_and_pages_once(pool):
    call(pool, "a", 2)
    call(pool, "b", 1)
    call(pool, "c", 1)
    call(pool, "d", 3)
    assert rows(pool, "select level from incident") == [(1,)]
    assert [r[0] for r in rows(pool, "select (payload->>'page')::bool from outbox order by id")] == [
        False, True, False, False]


def test_unknown_addresses_are_kept_apart(pool):
    assert call(pool, "x", building=None).incident_id != call(pool, "y", building=None).incident_id


def test_new_incident_after_the_old_one_closes(pool):
    a = call(pool, "a")
    with pool.connection() as c:
        c.execute("update incident set closed_at=now()")
    assert call(pool, "b").incident_id != a.incident_id


def run_worker(pool, handler, until, **kw):
    async def go():
        opts = {"base_s": 0.02, "cap_s": 0.1, "bypass_after_s": 30, "escalate_after_s": 30} | kw
        w = T.Worker(pool, "http://n8n/hook", "http://pager", **opts)
        w.client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        t = asyncio.create_task(w.run())
        for _ in range(300):
            await asyncio.sleep(0.02)
            if until():
                break
        w.stop.set()
        await t
        assert until(), "worker did not finish"
    asyncio.run(go())


def ok(req):
    return httpx.Response(200, json={"key": json.loads(req.content)["key"]})


def all_sent(pool):
    return lambda: rows(pool, "select count(*) from outbox where status<>'sent'") == [(0,)]


def test_retries_until_n8n_is_back(pool):
    seen = []

    def flaky(req):
        seen.append(json.loads(req.content)["key"])
        return httpx.Response(503) if len(seen) < 4 else ok(req)
    call(pool, "a")
    run_worker(pool, flaky, all_sent(pool))
    assert len(seen) == 4 and len(set(seen)) == 1


def test_empty_200_is_not_success(pool):
    n = []

    def liar(req):
        n.append(1)
        return httpx.Response(200, json={}) if len(n) < 3 else ok(req)
    call(pool, "a")
    run_worker(pool, liar, all_sent(pool))
    assert len(n) == 3


def test_emergency_bypasses_dead_n8n_once(pool):
    pages = []

    def dead(req):
        if req.url.host == "pager":
            pages.append(req.headers["idempotency-key"])
            return httpx.Response(200, json={})
        raise httpx.ConnectError("down")
    call(pool, "a", 1, 1)
    call(pool, "b", 2, 2)
    run_worker(pool, dead, lambda: rows(pool, "select max(attempts)>8 from outbox")[0][0], bypass_after_s=0.05)
    assert pages == ["incident:1:level1"]


def test_unanswered_page_escalates_then_stops_when_acknowledged(pool):
    call(pool, "a")
    with pool.connection() as c:
        c.execute("update incident set dispatched_at=now()-interval '11 minutes'")
        assert T.escalate(c, 600) == 1
        assert T.escalate(c, 600) == 0
        assert T.acknowledge(c, 1) and not T.acknowledge(c, 1)
        c.execute("update incident set dispatched_at=now()-interval '99 minutes'")
        assert T.escalate(c, 600) == 0


def test_expired_lease_is_picked_up_again(pool):
    call(pool, "a")
    with pool.connection() as c:
        assert len(T.claim(c, 9)) == 1 and T.claim(c, 9) == []
        c.execute("update outbox set next_at=now()")
        assert len(T.claim(c, 9)) == 1


def test_older_update_goes_out_before_newer(pool):
    call(pool, "a")
    call(pool, "b")
    with pool.connection() as c:
        first = T.claim(c, 9)
        assert [r[3]["kind"] for r in first] == ["opened"] and T.claim(c, 9) == []
        T._sent(c, first[0][0], first[0][2])
        assert [r[3]["kind"] for r in T.claim(c, 9)] == ["updated"]


def test_one_stuck_ticket_does_not_hold_up_the_rest(pool):
    done, start = [], time.monotonic()

    async def one_hangs(req):
        if json.loads(req.content)["incident_id"] == 1:
            await asyncio.sleep(4)
        done.append(time.monotonic() - start)
        return ok(req)
    for i in range(60):
        call(pool, f"s{i}", building=100 + i)
    start = time.monotonic()
    run_worker(pool, one_hangs, all_sent(pool))
    assert sorted(done)[58] < 3.5  # everyone else is out before the stuck one comes back


def test_urgent_ticket_is_not_starved_by_a_page_storm(pool):
    """Found live: 1,349 re-pages kept one urgent ticket waiting for almost four minutes."""
    order = []

    def note(req):
        order.append(json.loads(req.content)["level"])
        return ok(req)
    call(pool, "waiting", 2, building=1)
    for i in range(60):
        call(pool, f"e{i}", 1, building=100 + i)
    run_worker(pool, note, all_sent(pool), parallel=4)
    assert order.index(2) < 20 and order[:3].count(1) >= 2  # soon, and emergencies still move
