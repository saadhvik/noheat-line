"""How urgent is this call? Plain rules, so every decision can be explained and tested."""
import re
from dataclasses import dataclass, field
from datetime import datetime

LIFE, EMERGENCY, URGENT, ROUTINE = 0, 1, 2, 3
NAMES = {LIFE: "life safety", EMERGENCY: "emergency", URGENT: "urgent", ROUTINE: "routine"}

_HAZARDS = {
    "gas smell": r"\b(smell\w*|odou?r|leak\w*|stink\w*)\b[^.?!]{0,25}\bgas\b|\bgas\b[^.?!]{0,25}\b(smell\w*|odou?r|leak\w*)\b"
                 r"|\brotten eggs?\b",
    "carbon monoxide": r"\bcarbon monoxide\b|\b(co|c\.o\.) (alarm|detector)\b",
    "fire or smoke": r"\b(on fire|there'?s a fire|a fire (in|at|on)|flames?|smell\w* (of )?smoke|smoke (is )?(coming|filling|everywhere)"
                     r"|see smoke|full of smoke|burning smell)\b",
}
# Only a "no" right next to the hazard cancels it: "no heat and I smell gas" must still count.
_NOT = re.compile(
    r"\b(no|not|don'?t|doesn'?t|didn'?t|isn'?t|without|never)\s+((any|a|an|the|really|even|there'?s)\s+)*$", re.IGNORECASE)


def hazard(text: str) -> str | None:
    """Checked in code before any model sees the words. Leans toward a false alarm over a miss."""
    text = text.replace("\u2019", "'")
    for name, pattern in _HAZARDS.items():
        for m in re.finditer(pattern, text, re.IGNORECASE):
            if not _NOT.search(text[: m.start()]):
                return name
    return None


@dataclass
class Facts:
    problem: str | None = None  # no_heat | no_hot_water | both
    scope: str | None = None  # building | apartment
    vulnerable: bool | None = None
    indoor_f: float | None = None


@dataclass
class Decision:
    level: int
    reasons: list[str] = field(default_factory=list)


def legal_minimum(now: datetime, outside_f: float | None) -> int | None:
    """NYC heat rule. Unknown outside temperature counts as cold."""
    if 6 <= now.month <= 9:
        return None
    if 6 <= now.hour < 22:
        return 68 if outside_f is None or outside_f < 55 else None
    return 62


def triage(f: Facts, now: datetime, outside_f: float | None) -> Decision:
    if f.problem == "no_hot_water":
        return Decision(URGENT, ["hot water is required all year"])
    need = legal_minimum(now, outside_f)
    hot_water_too = f.problem == "both"
    if need is None:
        why = ["heat is not legally required right now"]
        return Decision(URGENT, [*why, "hot water is also out"]) if hot_water_too else Decision(ROUTINE, why)
    if f.indoor_f is not None and f.indoor_f >= need and not hot_water_too:
        return Decision(ROUTINE, [f"{f.indoor_f:g}F inside meets the {need}F minimum"])
    why = [f"heat must be at least {need}F right now"]
    # The law does not rank calls. These four upgrades are product choices.
    up = []
    if f.vulnerable:
        up.append("a baby, older person or medical condition in the home")
    if f.indoor_f is not None and f.indoor_f < 55:
        up.append(f"only {f.indoor_f:g}F inside")
    if outside_f is not None and outside_f <= 32:
        up.append(f"freezing outside ({outside_f:g}F)")
    if f.scope == "building":
        up.append("the whole building is out")
    return Decision(EMERGENCY if up else URGENT, why + up)
