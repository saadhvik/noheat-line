"""Score the ears and the form-filling on real tenants from public hearings.

    uv run python eval/run_speech.py small.en            # audio is streamed from the hearing video and cached in data/
"""
import json
import statistics as st
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import av
import numpy as np

from noheat import llm
from noheat.address import norm_street
from noheat.dialogue import GREETING
from noheat.speech import Whisper
from noheat.triage import hazard

CACHE = Path("data/speech")


def audio(case: dict) -> np.ndarray:
    f = CACHE / f"{case['id']}.npy"
    if not f.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        out = []
        with av.open(case["video"], timeout=40) as c:
            c.seek(int(max(0, case["start"] - 3) * av.time_base))
            rs = av.AudioResampler("s16", "mono", 16000)
            for fr in c.decode(audio=0):
                if fr.time > case["end"] + 0.5:
                    break
                if fr.time >= case["start"] - 0.3:
                    out += [r.to_ndarray()[0] for r in rs.resample(fr)]
        np.save(f, np.concatenate(out))
    return np.load(f).astype(np.float32) / 32768


def phone(x: np.ndarray) -> np.ndarray:
    """What a phone line does to a voice: 8 kHz and 8-bit mu-law."""
    n = len(x) // 2 * 2
    kernel = np.sinc(np.arange(-32, 33) / 2.1) * np.hamming(65)
    low = np.convolve(x[:n], kernel / kernel.sum(), "same")[::2]
    mu = 255
    y = np.round(np.sign(low) * np.log1p(mu * np.abs(low)) / np.log1p(mu) * 127) / 127
    y = np.sign(y) * np.expm1(np.abs(y) * np.log1p(mu)) / mu
    return np.interp(np.arange(n) / 2, np.arange(len(y)), y).astype(np.float32)


def grade(expect: dict, got: dict, text: str) -> dict:
    ok = {}
    for k, v in expect.items():
        if k == "hazard":
            ok[k] = bool(hazard(text)) == v
        elif k == "street":
            ok[k] = norm_street(v) in norm_street(got[k] or "")
        else:
            ok[k] = got[k] == v
    return ok


def main() -> None:
    cases = json.loads(Path("eval/real_speech.json").read_text())["cases"]
    hidden = Path("data/private/labels.json")  # one tenant's house number; the published label is 000
    for c in cases:
        if hidden.exists():
            c["expect"] |= json.loads(hidden.read_text()).get(c["id"], {})
    with ThreadPoolExecutor(4) as ex:
        clips = list(ex.map(audio, cases))
    ear = Whisper(sys.argv[1])
    tag = ear.size.replace(".", "_")
    ear.text(np.zeros(16000, np.float32))
    models = {"rules": None, "qwen3:4b": llm.Ollama(timeout_s=120)}
    if "--claude" in sys.argv:
        models["claude"] = llm.Claude(timeout_s=60)
    result = {"whisper": ear.size, "clips": len(cases), "stt_ms": [], "stt_ms_per_audio_s": [], "runs": {}}
    texts = []
    for x in clips:
        t = time.perf_counter()
        texts.append(ear.text(phone(x)))
        ms = (time.perf_counter() - t) * 1000
        result["stt_ms"].append(round(ms))
        result["stt_ms_per_audio_s"].append(round(ms / (len(x) / 16000)))
    for name, m in models.items():
        e = llm.Extractor(m)
        e(GREETING, "hello")
        e.log.clear()
        rows = []
        compute = []
        for c, text in zip(cases, texts, strict=True):
            got = e(GREETING, text)
            compute.append(getattr(m, "compute_ms", 0))
            rows.append({"id": c["id"], "ok": grade(c["expect"], got, text), "got": {k: got[k] for k in got if got[k] is not None}})
        flat = [v for r in rows for v in r["ok"].values()]
        result["runs"][name] = {
            "facts_right": sum(flat), "facts": len(flat), "clips_all_right": sum(all(r["ok"].values()) for r in rows),
            "median_model_ms": st.median(compute), "median_ms": st.median(x["ms"] for x in e.log) if e.log else 0, "errors": [x["error"] for x in e.log if x["error"]],
            "rows": rows}
        print(f"{name:10} {sum(flat)}/{len(flat)} facts, {result['runs'][name]['clips_all_right']}/{len(rows)} clips, "
              f"median {result['runs'][name]['median_ms']} ms ({st.median(compute)} ms without queueing)", flush=True)
        for r in rows:
            if not all(r["ok"].values()):
                print("   wrong:", r["id"], [k for k, v in r["ok"].items() if not v], "got", r["got"])
    print("speech to text: median", st.median(result["stt_ms"]), "ms;", st.median(result["stt_ms_per_audio_s"]), "ms per second of audio")
    Path(f"data/speech/heard_{tag}.json").write_text(json.dumps(dict(zip([c["id"] for c in cases], texts, strict=True)), indent=1))
    Path(f"reports/real_speech_{tag}.json").write_text(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
