"""One page for match day: each map, the lineup to expect, and the clearest habits with an answer.

It doesn't say which map to ban or pick. In our tests a team's results on a map said nothing about its later results
there, and neither did how often it played the map (see README)."""
from collections import Counter
from datetime import date

from . import insights
from .engine import games

PER_SIDE = 2     # habits per map and side
ROTATION = 30    # days without anyone playing a map before we take it to be out of rotation
ENOUGH = 3       # maps needed before "nothing stands out" means anything


def day(g):
    return date.fromisoformat(g["date"][:10]).toordinal()


def in_rotation(store, last):
    """Maps any team played in the month up to this match. None when too few matches were played to tell."""
    n = Counter(g["map"] for g in store.index if 0 <= day(last) - day(g) <= ROTATION)
    return set(n) if sum(n.values()) >= 30 else None


def lineup(store, team, rows):
    """Who played what the last time on this map, and how many of these maps had the same five agents."""
    last = rows[-1]
    five = sorted((p for p in store.game(last["id"])["players"].values() if p["team"] == team), key=lambda p: (store.riot["agents"].get(p["agent"], {}).get("role", ""), p["agent"]))
    return {"players": [{"name": p["name"], "agent": p["agent"]} for p in five], "n": sum(set(r["comps"][team]) == set(last["comps"][team]) for r in rows), "last": last["date"][:10]}


def summary(store, team, us, f):
    rows = games(store, team, f)
    current = in_rotation(store, max(rows, key=day)) if rows else None
    maps = []
    for map_, n in Counter(g["map"] for g in rows).most_common():
        # Early signs held up only a third of the time, so they stay off the page people prepare from.
        clear = {side: [c for c in insights.side_cards(store, team, us, f.but(map=map_, side=side)) if c["level"] != "thin"] for side in ("defender", "attacker")}
        # A habit that gives away the site changes what we do in the round, so it goes first.
        cards = {side: sorted(c, key=lambda c: not c.get("site"))[:PER_SIDE] for side, c in clear.items()}
        maps.append({"map": map_, "played": n, "enough": n >= ENOUGH, "current": current is None or map_ in current, "lineup": lineup(store, team, [g for g in rows if g["map"] == map_]), **cards})
    return {"team": store.name(team), "self": team == us or not us, "games": len(rows), "from": min((g["date"][:10] for g in rows), default=None), "to": max((g["date"][:10] for g in rows), default=None),
            "maps": sorted(maps, key=lambda m: not m["current"]), "lasting": store.lasting}
