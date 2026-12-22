"""Save the call first, deliver it second.

report() writes the call and its outgoing event in one transaction. The worker delivers events to n8n and
retries until it gets a 2xx. Every event has a key, so delivering it twice changes nothing.
"""
import asyncio
import json
import logging
import random
from dataclasses import asdict, dataclass

import httpx

from .triage import EMERGENCY, Decision, Facts

log = logging.getLogger("noheat.tickets")
LEASE_S = 60


@dataclass
class Saved:
    incident_id: int
    new_incident: bool
    level: int
    repeat_call: bool = False


def report(conn, call_id: str, building_id: int | None, address: str, apartment: str | None, facts: Facts,
           decision: Decision, partial: bool = False) -> Saved:
    with conn.transaction(), conn.cursor() as cur:
        # Two deliveries of the same call must not race each other.
        cur.execute("select pg_advisory_xact_lock(hashtextextended(%s, 0))", (call_id,))
        old = cur.execute("""select r.incident_id, i.level from report r join incident i on i.id=r.incident_id
                             where r.call_id=%s""", (call_id,)).fetchone()
        if old:
            return Saved(old[0], False, old[1], repeat_call=True)
        row = cur.execute("""insert into incident(building_id, address, level) values(%s,%s,%s)
                             on conflict (building_id) where closed_at is null do nothing returning id""",
                          (building_id, address, decision.level)).fetchone()
        new = row is not None
        raised = False
        if new:
            incident = row[0]
        else:
            incident, level = cur.execute("""select id, level from incident
                where building_id=%s and closed_at is null for update""", (building_id,)).fetchone()
            if decision.level < level:
                raised = True
                cur.execute("update incident set level=%s where id=%s", (decision.level, incident))
        cur.execute("insert into report(call_id,incident_id,apartment,level,facts,reasons) values(%s,%s,%s,%s,%s,%s)",
                    (call_id, incident, apartment, decision.level, json.dumps({**asdict(facts), "partial": partial}),
                     json.dumps(decision.reasons)))
        level, calls = cur.execute("""select i.level, count(*) from incident i join report r on r.incident_id=i.id
                                      where i.id=%s group by 1""", (incident,)).fetchone()
        page = level <= EMERGENCY and (new or raised)
        key = f"incident:{incident}:opened" if new else f"call:{call_id}"
        _event(cur, key, incident, "opened" if new else "updated",
               {"address": address, "apartment": apartment, "level": level, "calls": calls, "page": page,
                "page_key": f"incident:{incident}:level{level}", "reasons": decision.reasons, "partial": partial,
                "address_checked": building_id is not None})
        return Saved(incident, new, level)


def _event(cur, key: str, incident: int, kind: str, body: dict) -> None:
    payload = {"key": key, "incident_id": incident, "kind": kind, **body}
    cur.execute("insert into outbox(key, incident_id, kind, payload) values(%s,%s,%s,%s) on conflict(key) do nothing",
                (key, incident, kind, json.dumps(payload)))


def acknowledge(conn, incident_id: int) -> bool:
    return conn.execute("update incident set acked_at=now() where id=%s and acked_at is null",
                        (incident_id,)).rowcount == 1


def escalate(conn, after_s: float, limit: int = 3) -> int:
    """Page again, louder, when an emergency was sent out and nobody has answered."""
    with conn.transaction(), conn.cursor() as cur:
        rows = cur.execute("""update incident set escalations=escalations+1 where id in (
              select id from incident where level<=%s and acked_at is null and closed_at is null and escalations<%s
              and dispatched_at < now() - make_interval(secs => %s * (escalations+1)) for update skip locked)
            returning id, address, level, escalations""", (EMERGENCY, limit, after_s)).fetchall()
        for i, address, level, n in rows:
            _event(cur, f"incident:{i}:escalation{n}", i, "escalation",
                   {"address": address, "level": level, "page": True, "page_key": f"incident:{i}:escalation{n}",
                    "reasons": [f"no answer after {n} page(s)"]})
        return len(rows)


def claim(conn, n: int, oldest: bool = False) -> list[tuple[int, int, int, dict]]:
    """Lease events. If this worker dies, the lease runs out and another worker takes them."""
    with conn.transaction():
        return conn.execute("""update outbox set attempts=attempts+1, next_at=now()+make_interval(secs => %s)
            where id in (select id from outbox o where status='pending' and next_at<=now()
                         and not exists (select 1 from outbox e where e.incident_id=o.incident_id
                                         and e.status='pending' and e.id<o.id)  -- oldest first per incident
                         order by case when %s then 0 else (payload->>'level')::int end, id
                         limit %s for update skip locked)
            returning id, attempts, incident_id, payload""", (LEASE_S, oldest, n)).fetchall()


class Worker:
    def __init__(self, pool, webhook: str, pager: str, base_s: float = 1.0, cap_s: float = 60.0,
                 bypass_after_s: float = 60.0, escalate_after_s: float = 600.0, parallel: int = 16,
                 timeout_s: float = 20.0):
        self.pool, self.webhook, self.pager = pool, webhook, pager
        self.base_s, self.cap_s, self.bypass_after_s = base_s, cap_s, bypass_after_s
        self.escalate_after_s, self.parallel = escalate_after_s, parallel
        self.client = httpx.AsyncClient(timeout=timeout_s, limits=httpx.Limits(max_connections=parallel * 2))
        self.stop = asyncio.Event()

    def _db(self, fn, *a):
        with self.pool.connection() as c:
            return fn(c, *a)

    async def _deliver(self, row) -> None:
        oid, attempts, incident, payload = row
        try:
            r = await self.client.post(self.webhook, json=payload)
            r.raise_for_status()
            if r.json().get("key") != payload["key"]:
                raise ValueError("reply did not confirm this event")
        except (httpx.HTTPError, ValueError) as e:
            wait = random.uniform(0.5, 1) * min(self.cap_s, self.base_s * 2 ** min(attempts, 10))
            await asyncio.to_thread(self._db, _failed, oid, wait, f"{type(e).__name__}: {e}"[:300])
        else:
            await asyncio.to_thread(self._db, _sent, oid, incident)

    async def _bypass(self) -> None:
        """An emergency must reach a person even when n8n is down. Same page key, so no double page."""
        rows = await asyncio.to_thread(self._db, _overdue, self.bypass_after_s)
        for oid, incident, p in rows:
            try:
                r = await self.client.post(f"{self.pager}/pages", json={**p, "via": "bypass"},
                                           headers={"Idempotency-Key": p["page_key"]})
                r.raise_for_status()
                await asyncio.to_thread(self._db, _bypassed, oid, incident)
            except httpx.HTTPError as e:
                log.warning("direct page failed for incident %s: %s", incident, type(e).__name__)

    async def _every(self, seconds: float, job) -> None:
        while not self.stop.is_set():
            try:
                await job()
            except Exception:
                log.exception("background job failed; it will run again")
            try:
                await asyncio.wait_for(self.stop.wait(), seconds)
            except TimeoutError:
                pass

    async def _drain(self, oldest: bool = False) -> None:
        """One of `parallel` independent senders. A batch would wait for its slowest ticket."""
        while not self.stop.is_set() and (rows := await asyncio.to_thread(self._db, claim, 1, oldest)):
            await self._deliver(rows[0])

    async def run(self) -> None:
        async with asyncio.TaskGroup() as g:
            for i in range(self.parallel):
                # Most senders take the worst first. One takes the oldest, or a wave of pages starves the rest.
                oldest = i == 0 and self.parallel > 1
                g.create_task(self._every(0.25, lambda oldest=oldest: self._drain(oldest)))
            g.create_task(self._every(min(2.0, self.bypass_after_s / 4), self._bypass))
            g.create_task(self._every(min(10.0, self.escalate_after_s / 4), lambda: asyncio.to_thread(
                self._db, escalate, self.escalate_after_s)))
        await self.client.aclose()


def _failed(conn, oid: int, wait: float, error: str) -> None:
    conn.execute("update outbox set next_at=now()+make_interval(secs => %s), last_error=%s where id=%s",
                 (wait, error, oid))


def _sent(conn, oid: int, incident: int) -> None:
    conn.execute("update outbox set status='sent', sent_at=now(), last_error=null where id=%s", (oid,))
    conn.execute("update incident set dispatched_at=coalesce(dispatched_at, now()) where id=%s", (incident,))


def _overdue(conn, after_s: float) -> list:
    return conn.execute("""select id, incident_id, payload from outbox where status='pending'
        and (payload->>'page')::bool and not (payload ? 'paged') and created_at < now()-make_interval(secs => %s)
        order by id limit 50""", (after_s,)).fetchall()


def _bypassed(conn, oid: int, incident: int) -> None:
    conn.execute("update outbox set payload=payload || '{\"paged\": true}' where id=%s", (oid,))
    conn.execute("update incident set dispatched_at=coalesce(dispatched_at, now()) where id=%s", (incident,))


if __name__ == "__main__":  # python -m noheat.tickets
    import os

    from . import db
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    asyncio.run(Worker(db.pool(8), os.environ.get("NOHEAT_WEBHOOK", "http://127.0.0.1:5678/webhook/noheat"),
                       os.environ.get("NOHEAT_PAGER", "http://127.0.0.1:8091"), parallel=4).run())
