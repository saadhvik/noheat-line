"""Match a spoken address to one real building, or say it is not sure."""
import re
from dataclasses import dataclass, field

BOROUGHS = {"manhattan": "MANHATTAN", "new york": "MANHATTAN", "harlem": "MANHATTAN", "bronx": "BRONX",
            "brooklyn": "BROOKLYN", "queens": "QUEENS", "staten island": "STATEN ISLAND"}
_ABBR = {"ST": "STREET", "STR": "STREET", "AVE": "AVENUE", "AV": "AVENUE", "BLVD": "BOULEVARD", "RD": "ROAD",
         "PL": "PLACE", "DR": "DRIVE", "CT": "COURT", "PKWY": "PARKWAY", "TER": "TERRACE", "LN": "LANE",
         "SQ": "SQUARE", "HWY": "HIGHWAY", "E": "EAST", "W": "WEST", "N": "NORTH", "S": "SOUTH"}
_ORD = {"FIRST": "1", "SECOND": "2", "THIRD": "3", "FOURTH": "4", "FIFTH": "5", "SIXTH": "6", "SEVENTH": "7",
        "EIGHTH": "8", "NINTH": "9", "TENTH": "10", "ELEVENTH": "11", "TWELFTH": "12"}


@dataclass
class Building:
    id: int
    borough: str
    house: str
    street: str
    zip: str | None
    score: float = 1.0

    def say(self) -> str:
        return f"{self.house} {self.street.title()}, {self.borough.title()}"


@dataclass
class Match:
    status: str  # one | several | none
    candidates: list[Building] = field(default_factory=list)


def norm_street(s: str) -> str:
    s = re.sub(r"[^\w\s]", " ", s.upper().replace("'", ""))
    words = [re.sub(r"^(\d+)(ST|ND|RD|TH)$", r"\1", w) for w in s.split()]
    out = []
    for i, w in enumerate(words):
        if w == "ST" and i == 0 and len(words) > 1:
            out.append("ST")  # St Nicholas Avenue
        else:
            out.append(_ORD.get(w) or _ABBR.get(w, w))
    return " ".join(out)


def borough_in(text: str) -> str | None:
    low = text.lower()
    return next((v for k, v in BOROUGHS.items() if re.search(rf"\b{k}\b", low)), None)


def house_key(h: str) -> tuple[int, int] | None:
    """'26-09' -> (26, 9). '953A' -> (0, 953)."""
    m = re.match(r"\s*(\d+)\s*-\s*(\d+)", h)
    if m:
        return int(m[1]), int(m[2])
    m = re.match(r"\s*(\d+)", h)
    return (0, int(m[1])) if m else None


def _keys(house: str) -> list[tuple[int, int]]:
    """People say Queens numbers with or without the dash: 2609 can mean 26-09."""
    k = house_key(house)
    if k is None:
        return []
    keys = [k]
    digits = re.sub(r"\D", "", house)
    if k[0] == 0 and 3 <= len(digits) <= 5:
        keys.append((int(digits[:-2]), int(digits[-2:])))
    return keys


def _inside(key, lo: str, hi: str) -> bool:
    a, b = house_key(lo), house_key(hi)
    if not a or not b or key[0] != a[0]:
        return False
    return key == a or key == b or (a[1] <= key[1] <= b[1] and (key[1] - a[1]) % 2 == 0)


_SUFFIXES = "STREET|AVENUE|ROAD|BOULEVARD|PLACE|DRIVE|COURT|PARKWAY|TERRACE|LANE|SQUARE|HIGHWAY"
_SUFFIX = re.compile(rf" ({_SUFFIXES})$")
_COLS = "select b.building_id, b.borough, b.house_lo, b.house_hi, b.street, b.zip, s.score from"
_EXACT = """select building_id, borough, house_lo, house_hi, street, zip, 1.0 from building
    where street=%(s)s and (%(b)s::text is null or borough=%(b)s)"""
_SIMILAR = _COLS + """
    (select borough, street, case when street=%(s)s then 1.0 else similarity(street,%(s)s) end as score
       from street where (%(b)s::text is null or borough=%(b)s) and (street=%(s)s or similarity(street,%(s)s) >= 0.5)
       order by score desc limit 40) s join building b using(borough, street)"""
_CLOSE = _COLS + f"""
    (select borough, street, 0.95 - 0.2 * levenshtein_less_equal(regexp_replace(street, ' ({_SUFFIXES})$', ''), %(n)s, 3) as score
       from street where (%(b)s::text is null or borough=%(b)s) and length(street) < 200
        and levenshtein_less_equal(regexp_replace(street, ' ({_SUFFIXES})$', ''), %(n)s, %(far)s) <= %(far)s) s
    join building b using(borough, street)"""


def match(conn, house: str, street: str, borough: str | None = None) -> Match:
    want = norm_street(street)
    keys = _keys(house)
    if not want or not keys:
        return Match("none")
    found = _pick(conn.execute(_EXACT, {"s": want, "b": borough}).fetchall(), want, keys, house)
    if not found and conn.execute("select 1 from street where street=%s and (%s::text is null or borough=%s) limit 1",
                                  (want, borough, borough)).fetchone():
        return Match("none")  # a real street without that number: say so, do not offer a neighbour
    if not found:
        found = _pick(conn.execute(_SIMILAR, {"s": want, "b": borough}).fetchall(), want, keys, house)
    if not found:  # speech to text wrote "Wartman" for Wortman, or the caller left out "Avenue"
        name = _SUFFIX.sub("", want)
        far = 2 if len(name) >= 7 else 1 if len(name) >= 4 else 0
        found = _pick(conn.execute(_CLOSE, {"n": name, "b": borough, "far": far}).fetchall(), want, keys, house)
    exact = [b for b in found if b.score == 1.0]
    if exact:
        found = exact
    elif found:
        found = [b for b in found if b.score >= found[0].score - 0.1]
    return Match("none" if not found else "one" if len(found) == 1 else "several", found[:4])


def _way(street: str) -> set[str]:
    return set(street.split()) & {"EAST", "WEST", "NORTH", "SOUTH"}


def _pick(rows, want: str, keys, house: str) -> list[Building]:
    want_nums = re.findall(r"\d+", want)
    said_full = re.sub(r"[^A-Z0-9/]", "", house.upper())
    rank: dict[tuple, tuple] = {}
    hits: dict[tuple, Building] = {}
    for bid, boro, lo, hi, st, z, score in rows:
        if re.findall(r"\d+", st) != want_nums:
            continue  # 21 Street and 121 Street look alike but are different places
        if _way(want) and _way(st) and _way(want) != _way(st):
            continue  # East 14 Street is not West 14 Street
        k = next((k for k in keys if _inside(k, lo, hi)), None)
        if k is None:
            continue
        said = f"{k[0]}-{k[1]:02d}" if k[0] else str(k[1])
        b = Building(bid, boro, said, st, z, float(score))
        # "536A" is its own building, and a sloppy "2 to 1271" record must not swallow number 132
        same = re.sub(r"[^A-Z0-9/]", "", lo.upper()) == said_full
        better = (not same, house_key(hi)[1] - house_key(lo)[1], bid)
        if (boro, st, said) not in rank or better < rank[(boro, st, said)]:
            hits[(boro, st, said)], rank[(boro, st, said)] = b, better
    return sorted(hits.values(), key=lambda b: -b.score)


def open_violations(conn, building_id: int) -> int:
    return conn.execute("select count(*) from heat_violation where building_id=%s", (building_id,)).fetchone()[0]
