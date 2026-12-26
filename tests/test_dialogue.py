import json
from datetime import datetime
from types import SimpleNamespace as NS

import psycopg
import pytest
from psycopg_pool import ConnectionPool

from noheat import dialogue as D
from noheat import llm
from noheat.db import URL
from noheat.triage import EMERGENCY, LIFE

WINTER = datetime(2026, 1, 9, 14)


@pytest.fixture(scope="module")
def pool():
    with ConnectionPool(URL, min_size=1, max_size=4) as p:
        yield p


@pytest.fixture
def call(pool, monkeypatch):
    saved = []

    def report(conn, cid, building, address, apartment, facts, decision, partial=False):
        saved.append(NS(building=building, address=address, apartment=apartment, facts=facts, d=decision, partial=partial))
        return NS(incident_id=12, new_incident=True, level=decision.level)
    monkeypatch.setattr(D.tickets, "report", report)
    c = D.Call(pool, llm.Extractor(None), outside_f=20, now=lambda: WINTER)
    c.log = saved
    return c


def test_full_call_with_rules_only(call):
    r = call.hear("I have no heat at 953 Aldus Street in the Bronx")
    assert r.text == "I have 953 Aldus Street, Bronx. Is that right?"
    assert call.hear("yes").text == D.ASK["scope"]
    assert call.hear("the whole building").text == D.ASK["apartment"]
    assert call.hear("4B").text == D.ASK["vulnerable"]
    assert call.hear("yes, a baby").text == D.ASK["indoor_f"]
    r = call.hear("no")
    s = call.log[0]
    assert r.done and "emergency" in r.text and "12" in r.text
    assert (s.building, s.apartment, s.d.level, s.partial) == (44854, "4B", EMERGENCY, False)


def test_gas_stops_the_call_at_any_point(call):
    call.hear("no heat at 953 Aldus Street, Bronx")
    r = call.hear("yes and I smell gas")
    assert r.done and "9 1 1" in r.text and call.log[0].d.level == LIFE


def test_wrong_readback_starts_the_address_again(call):
    call.hear("no heat, 953 Aldus Street, Bronx")
    r = call.hear("no, it's 300 Audubon Avenue in Manhattan")
    assert "300 Audubon Avenue, Manhattan" in r.text


def test_unknown_address_goes_to_a_person(call):
    r = call.hear("no heat at 99999 Aldus Street, Bronx")
    assert "couldn't find" in r.text
    for t in ("99999 Aldus Street, Bronx", "99999 Aldus Street, Bronx", "my place", "4B", "no", "no"):
        r = call.hear(t)
        if r.done:
            break
    assert r.done and "a person will check it" in r.text and call.log[0].building is None


def test_hang_up_keeps_what_was_said(call):
    call.hear("no heat at 953 Aldus Street, Bronx")
    call.hang_up()
    call.hang_up()
    assert len(call.log) == 1 and call.log[0].partial and "953 Aldus" in call.log[0].address


def test_silence_then_hang_up_saves_nothing(call):
    call.hang_up()
    assert call.log == []


def test_mumbling_caller_still_reaches_an_end(call):
    for _ in range(20):
        r = call.hear("uh what")
        if r.done:
            break
    assert r.done and len(call.log) == 1


def test_database_down_is_said_out_loud(call, monkeypatch, tmp_path):
    def boom(*a, **k):
        raise psycopg.OperationalError("down")
    monkeypatch.setattr(D.tickets, "report", boom)
    monkeypatch.setattr(D, "SPOOL", tmp_path / "s.jsonl")
    call.confirmed = True
    r = call._finish()
    assert "could not send" in r.text and "paging" not in r.text
    assert json.loads((tmp_path / "s.jsonl").read_text())["call_id"] == call.id


def broken(q, t):
    raise TimeoutError


@pytest.mark.parametrize("model", [broken, lambda q, t: "junk", lambda q, t: {"house": "12"}])
def test_bad_model_never_breaks_a_turn(model):
    got = llm.Extractor(model)("", "no heat at 953 Aldus Street, Bronx")
    assert (got["house"], got["problem"], got["borough"]) == ("953", "no_heat", "BRONX")


def test_invented_details_are_dropped():
    lie = dict.fromkeys(llm.SCHEMA["properties"]) | {"house": "100", "street": "Main Street", "indoor_f": 41.0,
                                                     "apartment": "9Z", "borough": "QUEENS"}
    got = llm.grounded(lie, "it's freezing in here")
    assert not any(got.values())


def test_claude_reply_is_used_only_when_complete():
    body = json.dumps(dict.fromkeys(llm.SCHEMA["properties"]) | {"problem": "no_heat"})

    def client(stop):
        r = NS(stop_reason=stop, content=[NS(type="thinking"), NS(type="text", text=body)])
        return NS(messages=NS(create=lambda **k: r))
    assert llm.Claude(client=client("end_turn"))("q", "t")["problem"] == "no_heat"
    for bad in ("refusal", "max_tokens", "schema_enforcement_failed"):
        with pytest.raises(ValueError):
            llm.Claude(client=client(bad))("q", "t")


def test_silence_about_a_baby_is_not_a_no():
    assert llm.grounded({"vulnerable": False}, "no heat at my place", D.GREETING)["vulnerable"] is None
    assert llm.grounded({"vulnerable": False}, "no, nobody", D.ASK["vulnerable"])["vulnerable"] is False


@pytest.mark.parametrize("said,want", [
    ("I'm at seven, two, four Wortman", "I'm at 724 Wortman"), ("nine fifty three Aldus", "953 Aldus"),
    ("two of us", "two of us"), ("a tenant at 7.24, Wortman", "a tenant at 724, Wortman"), ("55.5 degrees", "55.5 degrees"), ("one oh five Main", "105 Main"), ("twenty twenty Broadway", "2020 Broadway")])
def test_spoken_house_numbers(said, want):
    from noheat.speech import digits
    assert digits(said) == want


@pytest.mark.parametrize("said,problem", [
    ("the heat goes off every Saturday", "no_heat"), ("the heat would not be turned back on", "no_heat"),
    ("the hot water keeps shutting off, the hot water shuts off", "no_hot_water"), ("he has to bathe in cold water", "no_hot_water"),
    ("we still don't have the dependable heat and hot water", "both"), ("we get too much heat", None),
    ("when they put it on it's so hot", None), ("the heat is fine", None)])
def test_how_people_really_say_it(said, problem):
    assert llm.rules("", said)["problem"] == problem


@pytest.mark.parametrize("said", ["I am a cancer patient, sir", "I had surgery on Saturday", "we have seniors here"])
def test_people_do_not_say_vulnerable(said):
    assert llm.rules("", said)["vulnerable"] is True


def test_a_no_nobody_said_is_dropped():
    assert llm.grounded({"yes": False}, "it's freezing", D.GREETING)["yes"] is None
    x = llm.Extractor(lambda q, t: {"yes": False, "problem": "no_hot_water"})
    assert x("I have 724 Wortman Avenue. Is that right?", "It doesn't shut off, it doesn't go back on")["yes"] is None


@pytest.mark.parametrize("said,want", [
    ("So I'm a tenant at 724-Wortman.", ("724", "Wortman")), ("a tenant at 724, Wortman, And my", ("724", "Wortman")),
    ("I live at 26-09 Jackson", ("26-09", "Jackson")), ("we lost heat at 9 Monday night", (None, None)),
    ("it came back at 9:30 AM", (None, None))])
def test_address_without_avenue(said, want):
    got = llm.rules("", said)
    assert (got["house"], got["street"]) == want


def test_model_is_skipped_when_the_rules_have_the_answer():
    calls = []
    x = llm.Extractor(lambda q, t: calls.append(t) or {})
    x(D.GREETING, "no heat at 953 Aldus Street")
    x(D.ASK["scope"], "the whole building")
    x("I have 953 Aldus Street, Bronx. Is that right?", "yes")
    x(D.ASK["apartment"], "apartment 4B")
    assert calls == []
    x(D.ASK["scope"], "well my neighbour upstairs, she's fine")
    x(D.GREETING, "my place is freezing")
    assert calls[-1] == "my place is freezing"


def test_talking_over_the_read_back_keeps_the_address(call):
    """The words are from a live call that played a real tenant's recording, with the house number changed."""
    assert call.hear("So I'm a tenant at 724, Wartman.").text == "I have 724 Wortman Avenue, Brooklyn. Is that right?"
    call.extract = lambda q, t: llm.rules(q, t) | {"house": "724"}
    r = call.hear("everyone in 724 building has been complaining about the water, the hot water")
    assert r.text == "Sorry, is it 724 Wortman Avenue, Brooklyn? Yes or no."
    call.hang_up()
    s = call.log[0]
    assert s.partial and s.address == "724 Wortman Avenue, Brooklyn" and s.building is None
    assert (s.facts.problem, s.facts.scope) == ("no_hot_water", "building")
