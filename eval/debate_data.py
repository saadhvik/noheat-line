"""Run the agent's own urgency rules on real hearing clips, and write the results for the website.

    uv run python eval/debate_data.py    # writes site/data/debate.json and site/test/legal.json

Facts are what the local model wrote down after speech-to-text. No words from the clips are copied.
"""
import json
from datetime import datetime
from pathlib import Path

from noheat import triage as T

NOW, OUTSIDE = datetime(2026, 2, 8, 9), 2.7
clips = {r["id"]: r for r in json.loads(Path("reports/real_speech_small_en.json").read_text())["runs"]["qwen3:4b"]["rows"]}
texts = json.loads(Path("data/real_speech_text.json").read_text())
out = []
for key in ("after-surgery", "weekend-cancer-patient", "seniors-not-turned-on", "not-no-heat", "inadequate-and-co"):
    got, danger = clips[key]["got"], T.hazard(texts[key])
    d = T.Decision(T.LIFE, [f"the caller mentioned {danger}"]) if danger else T.triage(
        T.Facts(got.get("problem"), got.get("scope"), got.get("vulnerable")), NOW, OUTSIDE)
    out.append({"id": key, "level": d.level, "reasons": d.reasons, "facts": {k: v for k, v in got.items() if k != "street"},
                "facts_right": all(clips[key]["ok"].values())})
    print(key, d.level, d.reasons, got)
Path("site/data/debate.json").write_text(json.dumps(out, separators=(",", ":")))
rows = [[f"2026-{m:02}-15T{h:02}:30", t, T.legal_minimum(datetime(2026, m, 15, h, 30), t)]
        for m in range(1, 13) for h in range(24) for t in (20, 54.9, 55)]
Path("site/test/legal.json").write_text(json.dumps(rows, separators=(",", ":")))
