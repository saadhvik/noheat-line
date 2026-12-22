"""The phone conversation. Code picks the next question and writes every reply."""
import json
import logging
import time
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from . import address as A
from . import tickets
from .triage import EMERGENCY, LIFE, ROUTINE, Decision, Facts, hazard, triage

log = logging.getLogger("noheat.dialogue")
NYC = ZoneInfo("America/New_York")
SPOOL = Path("data/unsaved_calls.jsonl")

GREETING = ("Hello, you've reached the building emergency line. I'm an automated assistant. "
            "What's going on, and what's the building address?")
LEAVE_NOW = ("That can be dangerous. Please leave the building now, and call 9 1 1 from outside. "
             "Don't touch any switches on the way out.")
ASK = {
    "address": "What's the building address, including the borough?",
    "problem": "Is it the heat, the hot water, or both?",
    "scope": "Is it only your apartment, or the whole building?",
    "apartment": "What's your apartment number?",
    "vulnerable": "Is there a baby, an older person, or anyone with a medical condition at home?",
    "indoor_f": "If you have a thermometer, how warm is it inside? If not, just say no.",
}


@dataclass
class Reply:
    text: str
    done: bool = False


@dataclass
class Call:
    pool: object
    extract: object
    outside_f: float | None = None
    now: object = lambda: datetime.now(NYC)
    id: str = field(default_factory=lambda: f"call-{uuid.uuid4().hex}")
    facts: Facts = field(default_factory=Facts)
    building: A.Building | None = None
    heard: dict = field(default_factory=lambda: {"house": None, "street": None, "borough": None})
    apartment: str | None = None
    confirmed: bool = False
    unverified: bool = False
    asked: dict = field(default_factory=dict)
    question: str = GREETING
    step: str = "address"
    choices: list = field(default_factory=list)
    saved: tickets.Saved | None = None
    done: bool = False

    def hear(self, text: str) -> Reply:
        if self.done:
            return Reply("This call is already logged. Goodbye.", True)
        if danger := hazard(text):
            self._address(self.extract(self.question, text), quiet=True)
            self._save(Decision(LIFE, [danger]))
            self.done = True
            return Reply(LEAVE_NOW, True)
        got = self.extract(self.question, text)
        self._take(got, text)
        reply = self._address(got) or self._ask() or self._finish()
        self.question = reply.text
        return reply

    def _take(self, got: dict, text: str) -> None:
        f = self.facts
        f.problem = _merge(f.problem, got["problem"])
        f.scope = got["scope"] or f.scope
        f.indoor_f = got["indoor_f"] if got["indoor_f"] is not None else f.indoor_f
        self.apartment = got["apartment"] or self.apartment
        if got["vulnerable"] is not None and not (f.vulnerable and got["vulnerable"] is False):
            f.vulnerable = got["vulnerable"]
        if self.step == "vulnerable" and f.vulnerable is None:
            f.vulnerable = got["yes"]
        if self.step == "apartment" and not self.apartment and len(text.split()) <= 4:
            self.apartment = text.strip(" .").upper()[:12]

    def _address(self, got: dict, quiet: bool = False) -> Reply | None:
        if self.confirmed or self.unverified:
            return None
        if self.building and self.step == "confirm" and not quiet:
            if got["yes"]:
                self.confirmed = True
                return None
            # Callers talk over the question and repeat their own number. Only a "no" or a new number starts over.
            if got["yes"] is None and got["house"] in (None, self.building.house):
                if self._again("confirm"):
                    return self._say("confirm", f"Sorry, is it {self.building.say()}? Yes or no.")
                self.unverified = True
                return None
            self.building, self.heard = None, dict.fromkeys(self.heard)
        for k in self.heard:
            self.heard[k] = got[k] or self.heard[k]
        h = self.heard
        if h["house"] and h["street"]:
            with self.pool.connection() as c:
                m = A.match(c, h["house"], h["street"], h["borough"])
            if m.status == "one":
                self.building = m.candidates[0]
                return None if quiet else self._say("confirm", f"I have {self.building.say()}. Is that right?")
            if m.status == "several" and not quiet and self._again("which"):
                boroughs = sorted({b.borough.title() for b in m.candidates})
                if len(boroughs) > 1:
                    return self._say("address", f"I found that address in {_or(boroughs)}. Which borough is it?")
                return self._say("address", f"Is it {_or([b.say() for b in m.candidates[:2]])}? "
                                            "Please say the full address.")
        if quiet:
            return None
        if self._again("address"):
            if h["house"] and h["street"]:
                heard = f"{h['house']} {h['street']}"
                self.heard = dict.fromkeys(h)
                return self._say("address", f"I couldn't find {heard} in the city's records. "
                                            "Please say the number, the street and the borough.")
            return self._say("address", ASK["address"])
        self.unverified = True  # stop asking; a person will check the address
        return None

    def _again(self, what: str, limit: int = 2) -> bool:
        self.asked[what] = self.asked.get(what, 0) + 1
        return self.asked[what] <= limit

    def _say(self, step: str, text: str) -> Reply:
        self.step = step
        return Reply(text)

    def _ask(self) -> Reply | None:
        f = self.facts
        missing = [("problem", f.problem), ("scope", f.scope), ("apartment", self.apartment),
                   ("vulnerable", f.vulnerable)]
        if f.problem != "no_hot_water":
            missing.append(("indoor_f", f.indoor_f))
        for name, value in missing:
            if value is None and self._again(name, 1 if name in ("indoor_f", "apartment", "scope") else 2):
                return self._say(name, ASK[name])
        return None

    def address_text(self) -> str:
        if self.building:
            return self.building.say()
        return " ".join(v for v in self.heard.values() if v) or "address unknown"

    def _save(self, d: Decision, partial: bool = False) -> bool:
        ok = self.building if self.confirmed else None
        try:
            with self.pool.connection() as c:
                self.saved = tickets.report(c, self.id, ok.id if ok else None, self.address_text(), self.apartment,
                                            self.facts, d, partial)
            return True
        except Exception:
            log.exception("could not save call %s; writing it to disk", self.id)
            SPOOL.parent.mkdir(exist_ok=True)
            with SPOOL.open("a", encoding="utf8") as fh:
                fh.write(json.dumps({"call_id": self.id, "address": self.address_text(), "apartment": self.apartment,
                                     "facts": asdict(self.facts), "level": d.level, "at": time.time()}) + "\n")
            return False

    def _decide(self) -> Decision:
        return triage(self.facts, self.now(), self.outside_f)

    def _finish(self) -> Reply:
        self.done = True
        d = self._decide()
        if not self._save(d):
            return Reply("I'm sorry, our system is down and I could not send this to the on-call person. "
                         "Please call 3 1 1 now to report it to the city.", True)
        what = {EMERGENCY: "I've marked this as an emergency and I'm paging the on-call person now.",
                ROUTINE: "I've logged this for the building office."}.get(
                    d.level, "I've logged this as urgent and sent it to the building's team.")
        more = "" if self.saved.new_incident else " Someone else in your building reported this too."
        check = "" if self.confirmed else " I couldn't confirm the address, so a person will check it."
        return Reply(f"{what}{more}{check} Your reference number is {self.saved.incident_id}. "
                     "You can also report it to the city by calling 3 1 1. Goodbye.", True)

    def hang_up(self) -> None:
        """The line dropped. Keep whatever they told us."""
        if self.done or not (self.facts.problem or any(self.heard.values())):
            return
        self.done = True
        d = self._decide()
        self._save(Decision(d.level, [*d.reasons, "the caller hung up early"]), partial=True)


def _merge(old: str | None, new: str | None) -> str | None:
    return "both" if old and new and old != new else new or old


def _or(items: list[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} or {items[-1]}"
