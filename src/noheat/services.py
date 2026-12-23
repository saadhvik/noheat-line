"""Local stand-ins for a CRM and a pager, with faults that can be switched on.

They behave the way real ones fail: errors, slow replies, and the nasty case where the CRM saves the ticket
but the reply never arrives.  Runs beside n8n in Docker: docker compose up -d services
"""
import asyncio
import json
import random
from contextlib import asynccontextmanager

from fastapi import FastAPI, Header, HTTPException

from . import db

FAULTS = {"crm_error": 0.0, "crm_lost_reply": 0.0, "crm_down": False, "pager_error": 0.0, "hang_s": 12.0}
rng = random.Random(7)


@asynccontextmanager
async def life(app):
    with db.pool(10) as app.state.pool:
        yield


app = FastAPI(lifespan=life)


@app.post("/faults")
async def faults(new: dict):
    unknown = set(new) - set(FAULTS)
    if unknown:
        raise HTTPException(400, f"unknown fault: {sorted(unknown)}")
    FAULTS.update(new)
    return FAULTS


def _save(table: str, column: str, key: str | None, body: dict) -> int:
    with app.state.pool.connection() as c:
        if key:  # same key: update the same row instead of adding one
            c.execute("select pg_advisory_xact_lock(hashtextextended(%s, 1))", (key,))
            row = c.execute(f"""update fake.{table} set body=%s::jsonb
                    || case when body ? 'via' then jsonb_build_object('via', body->'via') else '{{}}' end
                    where {column}=%s returning id""",
                            (json.dumps(body), key)).fetchone()
            if row:
                return row[0]
        return c.execute(f"insert into fake.{table}({column}, body) values(%s,%s) returning id",
                         (key, json.dumps(body))).fetchone()[0]


@app.post("/crm/tickets")
async def crm(body: dict, idempotency_key: str | None = Header(None)):
    if FAULTS["crm_down"] or rng.random() < FAULTS["crm_error"]:
        raise HTTPException(503, "CRM unavailable")
    ticket = await asyncio.to_thread(_save, "crm", "external_id", idempotency_key, body)
    if rng.random() < FAULTS["crm_lost_reply"]:
        await asyncio.sleep(FAULTS["hang_s"])  # saved, but the caller gives up waiting
        raise HTTPException(504, "timed out")
    return {"id": ticket}


@app.post("/pages")
async def page(body: dict, idempotency_key: str | None = Header(None)):
    if rng.random() < FAULTS["pager_error"]:
        raise HTTPException(503, "pager unavailable")
    return {"id": await asyncio.to_thread(_save, "page", "dedup_key", idempotency_key, body)}


@app.post("/alerts")
def alert(body: dict):
    """Where the n8n error workflow reports. Separate from the CRM and pager it watches."""
    with app.state.pool.connection() as c:
        c.execute("insert into fake.alert(body) values(%s)", (json.dumps(body),))
    return {"ok": True}
