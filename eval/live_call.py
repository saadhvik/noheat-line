"""One real call through LiveKit: a real tenant's recording goes in, the agent answers, the caller hangs up.

Needs `uv run python -m noheat.voice dev` running and data/speech/ filled by run_speech.py.
"""
import asyncio
import json
import sys
import time
import uuid
from pathlib import Path

import numpy as np
from livekit import api, rtc

from noheat import db

RATE = 16000


async def main(clip: str) -> None:
    room_name = f"noheat-{uuid.uuid4().hex[:8]}"
    token = (api.AccessToken("devkey", "secret").with_identity("caller")
             .with_grants(api.VideoGrants(room_join=True, room=room_name)).to_jwt())
    room, heard, first_audio, speech_end = rtc.Room(), [], [], [0.0]
    greeted = asyncio.Event()

    async def read(reader, who):
        text = await reader.read_all()
        heard.append((round(time.monotonic() - t0, 1), who, text))
        if who != "caller":
            greeted.set()

    async def listen(track):
        async for ev in rtc.AudioStream(track, sample_rate=RATE):
            loud = np.abs(np.frombuffer(ev.frame.data, dtype=np.int16)).max() > 500
            if loud and speech_end[0] and not first_audio:
                first_audio.append(time.monotonic() - speech_end[0])

    tasks = []
    room.register_text_stream_handler("lk.transcription", lambda r, who: tasks.append(asyncio.create_task(read(r, who))))
    room.on("track_subscribed", lambda track, *_: tasks.append(asyncio.create_task(listen(track))))
    t0 = time.monotonic()
    await room.connect("ws://127.0.0.1:7880", token)
    source = rtc.AudioSource(RATE, 1)
    await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("phone", source),
                                               rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
    await asyncio.wait_for(greeted.wait(), 60)
    await asyncio.sleep(1)
    pcm = np.load(f"data/speech/{clip}.npy")
    quiet = np.zeros(RATE // 50, np.int16)

    async def play(samples):
        for i in range(0, len(samples) - 320, 320):
            await source.capture_frame(rtc.AudioFrame(samples[i:i + 320].astype(np.int16).tobytes(), RATE, 1, 320))
    await play(pcm)
    speech_end[0] = time.monotonic()
    for _ in range(50 * 45):  # silence until the agent has answered
        await play(np.tile(quiet, 2))
        if first_audio and time.monotonic() - speech_end[0] > first_audio[0] + 6:
            break
    await room.disconnect()  # the caller hangs up mid-call
    await asyncio.sleep(6)
    with db.pool(1).connection() as c:
        row = c.execute("""select r.incident_id, r.level, r.facts, r.reasons, i.address from report r
                           join incident i on i.id=r.incident_id where call_id=%s""", (f"call-{room_name}",)).fetchone()
    out = {"clip": clip, "seconds_to_agent_voice": round(first_audio[0], 1) if first_audio else None,
           "agent_said": [h for h in heard if h[1] != "caller"], "saved_after_hang_up": row}
    print(json.dumps({**out, "caller_heard_as": [h for h in heard if h[1] == "caller"]}, indent=1, default=str))
    Path("reports/live_call.json").write_text(json.dumps(out, indent=1, default=str))


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "address-and-hot-water"))
