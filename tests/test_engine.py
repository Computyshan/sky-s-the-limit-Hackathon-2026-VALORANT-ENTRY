"""Rules checked on a tiny made-up match, so tests need no hackathon data."""
import json
from collections import Counter

import pytest

from server import engine, habits, insights, summary
from server.engine import Filters
from server.store import Store, missing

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
    (trapwire,) = u["abilities"]
    (s,) = trapwire["places"]
    assert (trapwire["used"]["k"], trapwire["used"]["n"]) == (18, 24)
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


def others(store, side="defender", rounds=100, **did):
    """Pretend another team played this map: how often it had each thing."""
    can = {"use|cypher": rounds, "use|jett": rounds, "use|sova": rounds, "anchor|cypher": rounds, "gun": rounds, "planted": rounds}
    store.baseline = {f"test|{side}": {"V": [can, did]}}
    store.others.cache_clear()


def cards(store, team="T", us="U", **f):
    return insights.insights(store, team, us, Filters(**f))["cards"]


def test_habit_is_shown_next_to_other_teams(store):
    others(store, **{"use|cypher|trapwire|A Main": 10})
    trap = next(c for c in cards(store) if c["kind"] == "utility")
    assert trap["title"] == "Cypher Trapwire at A Main"
    assert (trap["rate"], trap["others"], trap["level"]) == ({"k": 18, "n": 24, "pct": 75}, 10, "fair")
    assert trap["expect"] == round(100 * (18 + 60 * .1) / 84)
    assert (trap["maps"], trap["of"]) == (2, 2)


def test_what_everyone_does_is_not_a_habit(store):
    others(store, **{"use|cypher|trapwire|A Main": 75, "anchor|cypher|A": 100, "gun|operator": 60})
    assert cards(store) == []


def test_sentinel_card_names_the_empty_site(store):
    others(store, **{"use|cypher|trapwire|A Main": 75, "anchor|cypher|A": 30})
    anchor = next(c for c in cards(store) if c["kind"] == "anchor")
    assert anchor["title"] == "Cypher plays on A"
    assert "Go B: Cypher had nothing set up there in 18 of 18 rounds." in anchor["answer"]


def test_operator_card_gives_the_holder_and_the_angle(store):
    others(store, **{"use|cypher|trapwire|A Main": 75, "anchor|cypher|A": 100, "gun|operator": 5})
    gun = next(c for c in cards(store) if c["kind"] == "operator")
    assert gun["title"] == "Operator, mostly bo" and gun["rate"]["n"] == 22   # 24 rounds without the two pistols
    assert "Don't peek A Main early" in gun["answer"]


def test_utility_after_the_plant_is_not_counted(store):
    g = store.game("g1")
    before = habits.tally(habits.seen(store, g, "T", "defender"))[1]
    g["casts"].append([1, "p2", "cloudburst", 60, 10, 10, 0])   # planted at 50 s
    g["casts"].append([2, "p2", "cloudburst", 40, 10, 10, 0])
    after = habits.tally(habits.seen(store, g, "T", "defender"))[1]
    assert after["use", "jett", "cloudburst", "A Site"] - before["use", "jett", "cloudburst", "A Site"] == 1


def test_site_sign_leans_on_other_teams_when_plants_are_few():
    cue = ("cypher", "trapwire", "A Main")
    can, did = Counter({("cue", *cue): 6, ("planted",): 20}), Counter({("cue", *cue, "A"): 6, ("planted", "A"): 10, ("planted", "B"): 10})
    all_can, all_did = Counter({("cue", *cue): 100}), Counter({("cue", *cue, "A"): 50, ("cue", *cue, "B"): 50})
    site, guess, usual, n = habits.site_sign(can, did, all_can, all_did, cue)
    assert (site, usual, n) == ("A", .5, 6) and .5 < guess < .6   # 6 of 6 is not a promise


def test_a_likelier_site_is_not_called_the_favorite(store):
    text = insights.use_answer(store, "U", "test", "attacker", "sova", "recon-bolt", "A Main", [{"round": 1, "t": 5}], ("B", .26, .10, 13), False)
    assert "Lean" not in text and "isn't the favorite" in text
    assert "Lean B" in insights.use_answer(store, "U", "test", "attacker", "sova", "recon-bolt", "A Main", [{"round": 1, "t": 5}], ("B", .70, .40, 13), False)


def test_all_teams_table_matches_one_team(store):
    table = habits.everyone(store, store.index)["test|defender"]["T"]
    assert table[0]["use|cypher"] == 24 and table[1]["use|cypher|trapwire|A Main"] == 18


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


def test_summary_has_lineup_and_clear_habits_only(store):
    others(store, **{"use|cypher|trapwire|A Main": 10, "anchor|cypher|A": 90, "gun|operator": 5})
    page = summary.summary(store, "T", "U", Filters())
    (m,) = page["maps"]
    assert (m["played"], m["enough"], m["current"]) == (2, False, True)
    assert m["lineup"]["n"] == 2 and {p["name"] for p in m["lineup"]["players"]} == {"ann", "bo"}
    assert len(m["defender"]) == 2 and m["attacker"] == []
    assert all(c["level"] != "thin" for c in m["defender"])
    assert summary.summary(store, "T", "U", Filters(since="2027-01-01"))["maps"] == []


def test_map_nobody_plays_any_more_is_marked(store):
    old = store.index[0]
    store.index = [old | {"date": "2026-03-01T00:00:00Z", "map": "new"}] * 30 + [old]
    assert summary.in_rotation(store, store.index[0]) == {"new"}
    store.index = store.index[:5]
    assert summary.in_rotation(store, store.index[0]) is None   # too few matches to say


def test_habit_ids_stay_the_same_when_filters_change(store):
    others(store, **{"use|cypher|trapwire|A Main": 10})
    assert "test-defender-use-cypher-trapwire-a-main" in {c["id"] for c in cards(store)} & {c["id"] for c in cards(store, map="test", side="defender")}


def test_never_says_to_break_what_cannot_be_broken(store):
    answer = lambda ability, us="U": insights.use_answer(store, us, "test", "defender", "cypher", ability, "A Main", [{"round": 1, "t": -5}], None, False)
    assert answer("trapwire") == "Break it before you go in: Shock Bolt (Sova, in 2 of our 2 maps here)."
    assert answer("trapwire", us="nobody") == "Bait it or shoot it before you go in."   # no matches of ours: claim nothing about our agents
    assert all("reak it" not in answer(a) and "A Main" in answer(a) for a in ("shear", "arc-rose", "cyber-cage"))


def test_utility_and_key_habits_count_the_same_rounds(store):
    # Two spots 6 m apart are two clusters but one place, and only one of these is before the plant.
    for g in ("g1", "g2"):
        game = store.game(g)
        game["casts"] += [[9, "p1", "trapwire", -10, 36, 10, 0], [1, "p1", "trapwire", 60, 90, 90, 0], [2, "p1", "trapwire", 61, 90, 90, 0]]
    others(store, **{"use|cypher|trapwire|A Main": 10})
    card = next(c for c in cards(store, map="test", side="defender") if c["kind"] == "utility")
    (trapwire,) = engine.utility(store, "T", Filters(map="test", side="defender"))["abilities"]
    assert [p["zone"] for p in trapwire["places"]] == ["A Main"]
    assert trapwire["places"][0]["used"] == card["rate"] == {"k": 20, "n": 24, "pct": 83}


def test_utility_after_the_plant_is_its_own_filter(store):
    for g in ("g1", "g2"):
        store.game(g)["casts"] += [[1, "p1", "trapwire", 60, 90, 90, 0]]
    after = engine.utility(store, "T", Filters(map="test", phase="post"))
    assert after["casts"] == 2 and after["abilities"][0]["places"][0]["zone"] == "B Site"
    assert engine.utility(store, "T", Filters(map="test", phase="40s+"))["casts"] == 0


def test_utility_can_be_limited_to_one_place(store):
    assert engine.utility(store, "T", Filters(map="test", place="A Main"))["abilities"][0]["used"]["k"] == 18
    assert engine.utility(store, "T", Filters(map="test", place="B Site"))["abilities"] == []


def test_missing_data_names_the_next_step(store):
    folder = store.data
    assert "pipeline/baseline.py" in missing(folder)
    assert missing(folder, need=("riot.json", "index.json", "space.json")) is None
    (folder / "baseline.json").write_text("{}")
    assert missing(folder) is None
    (folder / "index.json").unlink()
    assert "pipeline/extract.py" in missing(folder)


def test_only_utility_left_at_the_player_is_an_exact_location(store):
    for g in ("g1", "g2"):
        store.game(g)["casts"] += [[1, "p1", a, 5, 10, 10, 0] for a in ("cyber-cage", "spycam", "something-new")]
    found = {a["ability"]: a for a in engine.utility(store, "T", Filters(map="test"))["abilities"]}
    # An ability nobody has sorted yet gets the warning too, rather than a wrong promise.
    assert {k: a["exact"] for k, a in found.items()} == {"trapwire": True, "cyber-cage": False, "spycam": False, "something-new": False}
    assert all(p["exact"] == a["exact"] for a in found.values() for p in a["places"])


def test_answers_do_not_claim_to_know_where_thrown_utility_is(store):
    answer = lambda side, ability: insights.use_answer(store, "U", "test", side, "cypher", ability, "A Main", [{"round": 1, "t": -5}], None, False)
    assert "thrown from A Main" in answer("defender", "cyber-cage")
    assert "coming through A Main" in answer("attacker", "trapwire") and "coming through" not in answer("attacker", "spycam")


def test_smokes_placed_from_a_map_have_no_direction(store):
    # The player looks at a map while placing these, so where they faced says nothing about the smoke.
    for g in ("g1", "g2"):
        store.game(g)["casts"] += [[1, "p2", a, 5, 10, 10, 0] for a in ("sky-smoke", "ruse", "nebula-dissipate", "cloudburst")]
    aims = {a["ability"]: a["places"][0]["aim"] for a in engine.utility(store, "T", Filters(map="test", cls="smoke"))["abilities"]}
    assert aims.pop("cloudburst") is not None
    assert aims == {"sky-smoke": None, "ruse": None, "nebula-dissipate": None}


def test_viper_wall_runs_from_the_player_the_way_they_faced(store):
    for g in ("g1", "g2"):
        # The same wall in four rounds, once thrown 12 degrees off, and another direction in one.
        store.game(g)["casts"] += [[i, "p2", "toxic-screen", -10, 30, 10, 90] for i in range(4)] + [[4, "p2", "toxic-screen", -10, 30, 10, 102]]
        store.game(g)["casts"] += [[5, "p2", "toxic-screen", -10, 30, 10, 0]] + ([[6, "p2", "toxic-screen", -10, 30, 10, 180]] if g == "g1" else [])
    (wall,) = engine.utility(store, "T", Filters(map="test", cls="smoke"))["abilities"]
    (place,) = wall["places"]
    # 60 m along the player's own y axis, which runs across the map image. Slightly off is still the same setup.
    setups = place["wall"]["setups"]
    assert [(s["line"], s["n"], len(s["throws"])) for s in setups[:2]] == [([0.1, 0.3, 0.7, 0.3], 10, 10), ([0.1, 0.3, 0.1, 0.9], 2, 2)]
    # One they only tried once is still listed, last.
    assert [s["n"] for s in setups] == [10, 2, 1] and place["wall"]["of"] == 13
    assert (place["u"], place["v"], place["aim"], place["exact"]) == (0.1, 0.3, 0, True)
    trap = engine.utility(store, "T", Filters(map="test", cls="placeable"))["abilities"][0]["places"][0]
    assert trap["wall"] is None


def test_answer_for_viper_wall_uses_the_known_direction(store):
    answer = insights.use_answer(store, "U", "test", "defender", "jett", "toxic-screen", "A Main", [{"round": 1, "t": -5}], None, False)
    assert "replay" not in answer and "map" in answer
