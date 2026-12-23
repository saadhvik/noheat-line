"""Run each measurement only while the computer is otherwise idle, and repeat any that something else interrupted.

A run is kept or repeated on processor load alone, never on its result. Every attempt is written to data/quiet.jsonl.
    uv run python eval/quiet.py
"""
import json
import statistics
import subprocess
import sys
import threading
import time
from pathlib import Path

import psutil

JOBS = [["eval/record.py", f"{o}-{m}"] for o in ("crm", "n8n") for m in ("naive", "hardened")]
JOBS += [["eval/replay.py", m] for m in ("naive", "hardened")]
LOG = Path("data/quiet.jsonl")


def wait_for_quiet(seconds: int = 60, limit: float = 30) -> None:
    calm = 0
    while calm < seconds:
        calm = calm + 5 if psutil.cpu_percent(5) < limit else 0


def quiet_enough(load: list[float]) -> bool:
    """Idle runs sit near 7%. Restarting n8n is allowed its short burst, a second job is not."""
    return bool(load) and statistics.median(load) < 30 and sum(x > 70 for x in load) <= len(load) * 0.15


def attempt(job: list[str]) -> bool:
    wait_for_quiet()
    load, done, began = [], threading.Event(), time.strftime("%H:%M:%S")

    def watch():
        while not done.is_set():
            load.append(psutil.cpu_percent(5))
    t = threading.Thread(target=watch)
    t.start()
    r = subprocess.run([sys.executable, *job], check=False, capture_output=True, text=True)
    done.set()
    t.join()
    kept = r.returncode == 0 and quiet_enough(load)
    line = {"job": job, "began": began, "ended": time.strftime("%H:%M:%S"), "exit": r.returncode, "kept": kept,
            "median": statistics.median(load), "over_70": sum(x > 70 for x in load), "samples": len(load),
            "said": (r.stdout if r.returncode == 0 else r.stderr)[-1500:]}
    with LOG.open("a") as f:
        f.write(json.dumps(line) + "\n")
    return kept


if __name__ == "__main__":
    for job in JOBS:
        for _ in range(8):
            if attempt(job):
                break
        else:
            sys.exit(f"{job} was interrupted 8 times")
    print("all kept")
