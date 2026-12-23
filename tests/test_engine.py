"""Rules checked on a tiny made-up match, so tests need no hackathon data."""
import json

import pytest

from server import engine
from server.engine import Filters
from server.store import Store

ZONES = [{"name": "A Site", "area": "A", "x": 10, "y": 10}, {"name": "B Site", "area": "B", "x": 90, "y": 90}, {"name": "A Main", "area": "A", "x": 30, "y": 10}]


@pytest.fixture
def store(tmp_path):
    (tmp_path / "games").mkdir()
    players = {"p1": {"name": "ann", "team": "T", "agent": "cypher"}, "p2": {"name": "bo", "team": "T", "agent": "jett"}, "q1": {"name": "cy", "team": "U", "agent": "sova"}}
    for p in players.values():
        p.update(k=1, d=1, a=0, dmg=100, fk=0)
    rounds = [{"n": i + 1, "side": {"T": "defender", "U": "attacker"}, "win": "T" if i % 2 else "U", "type": "", "first": "T", "plant": [50, 90, 90] if i < 6 else None,
               "eco": {"T": 20000}, "len": 100, "kills": [], "guns": [{"p": "p2", "w": "operator", "kept": i > 0, "died": 30, "track": [[1, 30, 10], [9, 30, 10], [25, 10, 10]]}] if i < 8 else []}
              for i in range(12)]
    # Trapwire placed in 9 rounds, twice in round 0: that is still one round.
    casts = [[i, "p1", "trapwire", -10, 30.2, 10.1, 0] for i in range(9)] + [[0, "p1", "trapwire", -9, 30.5, 10.4, 0], [0, "q1", "recon-bolt", 5, 30, 10, 0]]
    index = []
    for gid in ("g1", "g2"):
        game = {"id": gid, "series": gid, "date": "2026-01-01T00:00:00Z", "event": "E - 1", "patch": "12.0", "map": "test", "winner": "T",
                "teams": {"T": ["Tee", 6], "U": ["You", 6]}, "players": players, "rounds": rounds, "casts": casts}
        (tmp_path / "games" / f"{gid}.json").write_text(json.dumps(game))
        index.append({k: game[k] for k in ("id", "series", "date", "event", "patch", "map", "winner", "teams")} | {"comps": {"T": ["cypher", "jett"], "U": ["sova"]}, "rounds": 12})
    (tmp_path / "index.json").write_text(json.dumps(index))
    (tmp_path / "space.json").write_text(json.dumps({"test": {"30,10,a": 30, "30,10,d": 30, "10,10,d": 90}}))
    (tmp_path / "riot.json").write_text(json.dumps({"maps": {"test": {"name": "Test", "img": "", "xm": .01, "xa": 0, "ym": .01, "ya": 0, "zones": ZONES}},
                                                    "agents": {a: {"name": a.title(), "role": "", "img": "", "abilities": {}} for a in ("cypher", "jett", "sova")}, "aliases": {}}))
    return Store(tmp_path)


def test_spot_counts_distinct_rounds_for_one_team(store):
    u = engine.utility(store, "T", Filters(map="test"))
    assert len(u["spots"]) == 1
    s = u["spots"][0]
    assert (s["used"]["k"], s["used"]["n"], s["zone"]) == (18, 24, "A Main")
    assert s["when"][0] == {"id": "Setup", "n": 18}
    assert s["won"]["n"] + s["wonWithout"]["n"] == 24


def test_filters_narrow_rounds(store):
    assert engine.utility(store, "T", Filters(map="test", side="attacker"))["rounds"] == 0
    assert engine.utility(store, "T", Filters(map="test", player="bo"))["casts"] == 0
    assert engine.utility(store, "T", Filters(map="test", phase="0-20s"))["casts"] == 0
    assert engine.games(store, "T", Filters(comp="jett,sova")) == []
    assert engine.games(store, "T", Filters(until="2025-12-31")) == []


def test_operator_possession_and_windows(store):
    o = engine.operator(store, "T", Filters(map="test"))
    assert (o["held"]["k"], o["held"]["n"], o["players"][0]["id"]) == (16, 24, "bo")
    assert o["bought"]["k"] == 2
    early, mid, late = o["windows"]
    assert early["zones"][0]["zone"] == "A Main" and early["zones"][0]["pct"] == 100
    assert mid["zones"][0]["zone"] == "A Site"
    assert late["n"] == 0  # the holder died at 30 s
    assert early["forward"]["pct"] == 100 and mid["forward"]["pct"] == 0


def test_insights_show_evidence_and_plant_sites(store):
    cards = engine.insights(store, "T", "U", Filters())["cards"]
    trap = next(c for c in cards if c["kind"] == "utility")
    assert trap["rate"] == {"k": 18, "n": 24, "pct": 75}
    assert trap["spot"]["used"] == trap["rate"] and trap["spot"]["players"] == [{"name": "ann", "n": 18}]
    assert "attackers won 6 of 12 after planting B" in trap["counter"]["evidence"]
    assert any(c["kind"] == "operator" and c["zone"] == "A Main" for c in cards)


def test_small_samples_never_look_strong():
    assert engine.strength(5, 5) == "thin"
    assert engine.strength(30, 40) == "strong"
    assert engine.wilson(0, 0) == 0


def test_abilities_during_a_long_pause_count_as_setup():
    assert engine.window(-2103.6) == "Setup"
    assert engine.window(12000) == "40s+"


def test_team_names_and_missing_logos(store):
    store.by_team["T"][-1]["teams"]["T"][0] = "Tee (2)"
    assert store.name("T") == "Tee"
    assert store.logos.get("T") is None


def test_report_can_be_limited_to_one_map(store):
    assert engine.report(store, "T", Filters(map="test"))["games"] == 2
    assert engine.report(store, "T", Filters(map="other"))["games"] == 0
