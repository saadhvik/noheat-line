"""Talk to the agent from a browser and watch the ticket appear.  uvicorn noheat.web:app --port 8092"""
import os
import re
import uuid
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from livekit import api

from . import db

URL = os.environ.get("LIVEKIT_URL", "ws://127.0.0.1:7880")
KEY, SECRET = os.environ.get("LIVEKIT_API_KEY", "devkey"), os.environ.get("LIVEKIT_API_SECRET", "secret")
LEVELS = ["Life safety", "Emergency", "Urgent", "Routine"]


@asynccontextmanager
async def life(app):
    with db.pool(3) as app.state.pool:
        yield


app = FastAPI(lifespan=life)


@app.get("/")
def page():
    return FileResponse(Path(__file__).parents[2] / "web" / "index.html")


@app.post("/call")
def call():
    room = f"noheat-{uuid.uuid4().hex}"  # unguessable: it is also the key to read this call's ticket
    token = (api.AccessToken(KEY, SECRET).with_identity("caller").with_ttl(timedelta(minutes=10))
             .with_grants(api.VideoGrants(room_join=True, room=room)).to_jwt())
    return {"room": room, "url": URL, "token": token}


@app.get("/call/{room}")
def ticket(room: str):
    if not re.fullmatch(r"noheat-[0-9a-f]{32}", room):
        raise HTTPException(404)
    with app.state.pool.connection() as c:
        r = c.execute("""select i.id, i.address, r.apartment, r.level, r.reasons, r.facts->>'partial',
              i.building_id, (select count(*) from report x where x.incident_id=i.id),
              (select count(*) from heat_violation v where v.building_id=i.building_id),
              (select status from outbox o where o.incident_id=i.id order by o.id desc limit 1),
              (select attempts from outbox o where o.incident_id=i.id order by o.id desc limit 1)
            from report r join incident i on i.id=r.incident_id where r.call_id=%s""", (f"call-{room}",)).fetchone()
    if not r:
        return {"ticket": None}
    return {"ticket": {"id": r[0], "address": r[1], "apartment": r[2], "level": LEVELS[r[3]], "reasons": r[4],
                       "partial": r[5] == "true", "address_checked": r[6] is not None, "calls": r[7],
                       "open_violations": r[8], "delivery": r[9], "tries": r[10]}}
