import psycopg
import pytest

from noheat import address as A
from noheat.db import URL


@pytest.fixture(scope="module")
def conn():
    with psycopg.connect(URL) as c:
        if not c.execute("select count(*) from building").fetchone()[0]:
            pytest.skip("run python -m noheat.ingest first")
        yield c


@pytest.mark.parametrize("said,want", [
    ("E 149th St.", "EAST 149 STREET"), ("St. Nicholas Ave", "ST NICHOLAS AVENUE"), ("Fifth Avenue", "5 AVENUE"),
    ("21st street", "21 STREET"), ("St Marks Pl", "ST MARKS PLACE")])
def test_norm(said, want):
    assert A.norm_street(said) == want


def test_range_keeps_the_side_of_the_street():
    assert A._inside((0, 104), "100", "108")
    assert not A._inside((0, 105), "100", "108")
    assert not A._inside((27, 9), "26-01", "26-11")


def test_real_buildings(conn):
    m = A.match(conn, "953", "Aldus St", "BRONX")
    assert m.status == "one" and m.candidates[0].id == 44854
    assert A.match(conn, "36-13", "23rd Avenue", "QUEENS").candidates[0].id == 408272


def test_queens_number_without_dash(conn):
    assert A.match(conn, "3613", "23rd Ave", "QUEENS").candidates[0].id == 408272


def test_misheard_street_still_found(conn):
    assert A.match(conn, "953", "Aldis Street", "BRONX").candidates[0].id == 44854


def test_same_address_in_two_boroughs_is_not_guessed(conn):
    row = conn.execute("""select a.house_lo, a.street from building a join building b using(house_lo, street)
        where a.borough='BROOKLYN' and b.borough='MANHATTAN' order by 1,2 limit 1""").fetchone()
    assert A.match(conn, *row).status == "several"


def test_number_streets_do_not_blur(conn):
    m = A.match(conn, "36-13", "123 Avenue", "QUEENS")
    assert all("123" in b.street for b in m.candidates)


@pytest.mark.parametrize("h,s", [("", "Aldus"), ("abc", "Aldus"), ("953", ""), ("999999", "Aldus Street")])
def test_nonsense(conn, h, s):
    assert A.match(conn, h, s).status == "none"


@pytest.mark.parametrize("heard", ["Wartman", "Wardman", "Wortman"])
def test_misheard_street_still_finds_the_building(conn, heard):
    m = A.match(conn, "724", heard)
    assert m.status == "one" and m.candidates[0].street == "WORTMAN AVENUE"


def test_unknown_street_is_not_forced(conn):
    assert A.match(conn, "724", "Zebra").status == "none"


@pytest.mark.parametrize("house,street,boro,lo", [
    ("536A", "Monroe Street", "BROOKLYN", "536A"), ("132", "New York Avenue", "BROOKLYN", "132"),
    ("615 1/2", "Hudson Street", "MANHATTAN", "615 1/2")])
def test_the_exact_building_wins(conn, house, street, boro, lo):
    m = A.match(conn, house, street, boro)
    assert conn.execute("select house_lo from building where building_id=%s", (m.candidates[0].id,)).fetchone()[0] == lo


@pytest.mark.parametrize("house,street", [("222", "East 14 Street"), ("1060", "Amsterdam Avenue"), ("51", "East 82 Street")])
def test_unregistered_address_is_not_swapped_for_another(conn, house, street):
    assert A.match(conn, house, street, "MANHATTAN").status == "none"
