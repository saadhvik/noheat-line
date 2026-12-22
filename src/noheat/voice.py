"""LiveKit agent. One room is one phone call.

    python -m noheat.voice dev        # then join a room, or point a Twilio number at LiveKit SIP
"""
import asyncio
import logging
import os
import time

import httpx
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, JobProcess, StopResponse, cli
from livekit.plugins import silero

from . import db
from .dialogue import GREETING, Call
from .llm import Extractor, default_model
from .speech import Piper, Whisper

log = logging.getLogger("noheat.voice")
for k, v in {"LIVEKIT_URL": "ws://127.0.0.1:7880", "LIVEKIT_API_KEY": "devkey", "LIVEKIT_API_SECRET": "secret"}.items():
    os.environ.setdefault(k, v)  # the values `livekit-server --dev` prints; local only


def outside_f() -> float | None:
    try:
        r = httpx.get("https://api.open-meteo.com/v1/forecast", timeout=2, params={
            "latitude": 40.78, "longitude": -73.97, "current": "temperature_2m", "temperature_unit": "fahrenheit"})
        return float(r.raise_for_status().json()["current"]["temperature_2m"])
    except (httpx.HTTPError, KeyError, ValueError):
        return None  # triage treats unknown as cold


class Line(Agent):
    def __init__(self, call: Call, on_done):
        super().__init__(instructions="unused: code writes every reply")
        self.call, self.on_done, self.turns = call, on_done, []
        self._one = asyncio.Lock()

    async def on_enter(self) -> None:
        self.session.say(GREETING, allow_interruptions=True)

    async def on_user_turn_completed(self, turn_ctx, new_message) -> None:
        text = (new_message.text_content or "").strip()
        if text:
            async with self._one:
                start = time.perf_counter()
                reply = await asyncio.to_thread(self.call.hear, text)
                self.turns.append(round((time.perf_counter() - start) * 1000))
                log.info("turn", extra={"heard": text, "reply": reply.text, "think_ms": self.turns[-1]})
                speech = self.session.say(reply.text, allow_interruptions=not reply.done)
            if reply.done:
                asyncio.create_task(self._end(speech))
        raise StopResponse

    async def _end(self, speech) -> None:
        await speech.wait_for_playout()
        self.on_done()


def prewarm(proc: JobProcess) -> None:
    proc.userdata.update(vad=silero.VAD.load(min_silence_duration=0.6), stt=Whisper(), tts=Piper(), pool=db.pool(2))
    extract = Extractor(default_model())
    extract("", "hello")  # load the model before the first caller
    proc.userdata["extract"] = extract


MAX_CALLS = int(os.environ.get("NOHEAT_MAX_CALLS", "4"))


def lines_in_use(worker: AgentServer) -> float:
    """LiveKit's default is the machine's CPU use, so a busy computer silently refuses callers."""
    return min(1.0, len(worker.active_jobs) / MAX_CALLS)


# one warm process: the first caller must not wait for the speech models to load
server = AgentServer(setup_fnc=prewarm, initialize_process_timeout=120, num_idle_processes=1, load_fnc=lines_in_use,
                     load_threshold=0.99)


@server.rtc_session()
async def answer(ctx: JobContext) -> None:
    u = ctx.proc.userdata
    call = Call(u["pool"], u["extract"], outside_f=await asyncio.to_thread(outside_f), id=f"call-{ctx.room.name}")

    async def lost() -> None:
        await asyncio.to_thread(call.hang_up)

    ctx.add_shutdown_callback(lost)
    session = AgentSession(vad=u["vad"], stt=u["stt"], tts=u["tts"], user_away_timeout=None,
                           # LiveKit's defaults call its cloud to judge interruptions; keep callers' audio here
                           turn_handling={"turn_detection": "vad", "interruption": {"mode": "vad"},
                                          "endpointing": {"min_delay": 0.4}})
    session.on("close", lambda _: ctx.shutdown("call ended"))
    await session.start(Line(call, lambda: ctx.shutdown("call finished")), room=ctx.room)


if __name__ == "__main__":
    cli.run_app(server)
