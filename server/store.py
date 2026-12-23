"""Loads the git-ignored extracts and answers "where is this?" questions."""
import json
import math
import pathlib
import re
from collections import Counter
from functools import lru_cache

DATA = pathlib.Path(__file__).resolve().parent.parent / "data"


# What the app can't run without, in the order the README builds it. Without the baseline no habit would ever show.
STEPS = {"riot.json": "assets", "index.json": "extract", "space.json": "extract", "baseline.json": "baseline"}


def missing(data=DATA, need=tuple(STEPS)):
    """The setup step to run next, as a sentence without its full stop. None when everything is there."""
    step = next((STEPS[name] for name in need if not (data / name).exists()), None)
    return step and f'The match data isn\'t ready. Run "uv run python pipeline/{step}.py"'


def slug(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


class Store:
    def __init__(self, data=DATA):
        read = lambda name: json.loads((data / name).read_text())
        self.data = data
        self.index, self.riot, self.space = read("index.json"), read("riot.json"), read("space.json")
        self.baseline = read("baseline.json") if (data / "baseline.json").exists() else {}
        self.lasting = read("backtest.json") if (data / "backtest.json").exists() else {}
        self.logos = read("logos.json") if (data / "logos.json").exists() else {}
        self.heights = read("heights.json") if (data / "heights.json").exists() else {}
        self.by_team = {}
        for g in self.index:
            for t in g["teams"]:
                self.by_team.setdefault(t, []).append(g)
        self.game = lru_cache(maxsize=600)(self._game)
        self.zone = lru_cache(maxsize=None)(self._zone)
        self.attack_share = lru_cache(maxsize=None)(self._attack_share)
        self.others = lru_cache(maxsize=256)(self._others)

    def _game(self, game_id):
        return json.loads((self.data / "games" / f"{game_id}.json").read_text())

    def name(self, team):
        """Without the "(2)" GRID adds to tell apart teams that share a name."""
        return re.sub(r"\s*\(\d+\)$", "", self.by_team[team][-1]["teams"][team][0]).strip()

    def _others(self, map_, side, team):
        """Every other team's rounds on this map and side, added up: (situations, features)."""
        can, did = Counter(), Counter()
        for t, (c, d) in self.baseline.get(f"{map_}|{side}", {}).items():
            if t != team:
                can.update(c)
                did.update(d)
        return tuple(Counter({tuple(k.split("|")): v for k, v in x.items()}) for x in (can, did))

    def _zone(self, map_, x, y):
        """Name of the closest official callout, for a spot in whole metres."""
        zones = self.riot["maps"][map_]["zones"]
        return min(zones, key=lambda z: (z["x"] - x) ** 2 + (z["y"] - y) ** 2)["name"]

    def area(self, map_, x, y):
        """A, B, C or Mid."""
        z = self.zone(map_, round(x), round(y))
        return z.split(" ")[0]

    def site(self, map_, x, y):
        """The bomb site a plant belongs to: the nearest callout that is itself a site."""
        sites = [z for z in self.riot["maps"][map_]["zones"] if z["name"].endswith(" Site")]
        return min(sites, key=lambda z: (z["x"] - x) ** 2 + (z["y"] - y) ** 2)["name"].split(" ")[0]

    def uv(self, map_, x, y):
        m = self.riot["maps"][map_]
        return round(y * m["xm"] + m["xa"], 4), round(x * m["ym"] + m["ya"], 4)

    def turn(self, map_, yaw):
        """In-game aim direction -> clockwise degrees on the map image (0 = right)."""
        m = self.riot["maps"][map_]
        r = math.radians(yaw)
        return math.degrees(math.atan2(math.cos(r) * m["ym"], math.sin(r) * m["xm"]))

    def _attack_share(self, map_, x, y):
        """Of everyone standing within 3 m of here in the first 25 s, across all matches, how many were attackers."""
        cells, a, d = self.space[map_], 0, 0
        for i in range(-3, 4):
            for j in range(-3, 4):
                a += cells.get(f"{x + i},{y + j},a", 0)
                d += cells.get(f"{x + i},{y + j},d", 0)
        return a / (a + d) if a + d >= 20 else None

    def ability(self, agent, ability):
        """Display name and icon for a GRID ability id."""
        known = self.riot["agents"].get(agent, {}).get("abilities", {})
        key = slug(ability)
        hit = known.get(self.riot["aliases"].get(key, key))
        return hit or {"name": ability.replace("-", " ").title(), "img": None}
