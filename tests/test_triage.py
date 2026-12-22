from datetime import datetime

import pytest

from noheat.triage import EMERGENCY, ROUTINE, URGENT, Facts, hazard, legal_minimum, triage

DAY, NIGHT, JULY = datetime(2026, 1, 9, 14), datetime(2026, 1, 9, 23), datetime(2026, 7, 9, 14)


@pytest.mark.parametrize("now,out,want", [
    (DAY, 54, 68), (DAY, 55, None), (NIGHT, 70, 62), (JULY, 40, None), (DAY, None, 68),
    (datetime(2026, 1, 9, 6), 30, 68), (datetime(2026, 1, 9, 5, 59), 30, 62), (datetime(2026, 1, 9, 22), 30, 62),
    (datetime(2026, 10, 1, 23), 60, 62), (datetime(2026, 5, 31, 23), 60, 62), (datetime(2026, 6, 1, 1), 40, None)])
def test_legal_minimum(now, out, want):
    assert legal_minimum(now, out) == want


@pytest.mark.parametrize("f,now,out,want", [
    (Facts("no_heat", "apartment"), DAY, 45, URGENT),
    (Facts("no_heat", "apartment", vulnerable=True), DAY, 45, EMERGENCY),
    (Facts("no_heat", "building"), DAY, 45, EMERGENCY),
    (Facts("no_heat", "apartment"), DAY, 20, EMERGENCY),
    (Facts("no_heat", "apartment", indoor_f=50), DAY, 45, EMERGENCY),
    (Facts("no_heat", "apartment", vulnerable=True, indoor_f=70), DAY, 20, ROUTINE),
    (Facts("both", "apartment", indoor_f=70), DAY, 45, URGENT),
    (Facts("no_hot_water", "building"), JULY, 85, URGENT),
    (Facts("no_heat", "building"), JULY, 60, ROUTINE),
    (Facts(None), DAY, None, URGENT)])
def test_levels(f, now, out, want):
    d = triage(f, now, out)
    assert d.level == want and d.reasons


@pytest.mark.parametrize("t", [
    "I smell gas in the hallway", "there's a gas smell", "it smells like gas", "it smells like rotten eggs",
    "the carbon monoxide alarm went off", "my CO detector is beeping", "the boiler room is on fire",
    "smoke is coming from the vent", "no heat, and I think there's a gas leak", "we have no heat and I smell gas",
    "no heat smell gas", "not sure but I smell gas"])
def test_hazard(t):
    assert hazard(t)


@pytest.mark.parametrize("t", [
    "I have no heat", "no, I don't smell any gas", "there is no gas smell", "the gas heater is off",
    "I live by the fire escape", "company said they fired the super", "the smoke detector battery is low"])
def test_no_hazard(t):
    assert hazard(t) is None
