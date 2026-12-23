"""Tendencies: every number returned here carries the rounds it was counted from."""
import math
from collections import Counter, defaultdict

from .abilities import EXACT, FROM_A_MAP, WALLS, class_of
from .habits import PISTOLS
from .store import Store

# Open-ended, because a technical pause can put a buy phase more than 1000 seconds before the round.
WINDOWS = [("Setup", -math.inf, 0), ("0-20s", 0, 20), ("20-40s", 20, 40), ("40s+", 40, math.inf)]
SPOT = 4         # metres: casts closer than this count as the same spot
FORWARD = 0.25   # a defender is "forward" where at least this share of early-round presence is attackers


def window(t):
    return next(name for name, lo, hi in WINDOWS if lo <= t < hi)


def wilson(k, n):
    """Lower end of the 95% interval: how big the rate is even if we were lucky with the sample."""
    if not n:
        return 0
    p, z = k / n, 1.96
    return (p + z * z / (2 * n) - z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n)


def strength(k, n):
    lo = wilson(k, n)
    return "strong" if n >= 30 and lo >= 0.4 else "fair" if n >= 15 and lo >= 0.2 else "thin"


def rate(k, n):
    return {"k": k, "n": n, "pct": round(100 * k / n) if n else None}


class Filters:
    def __init__(self, map=None, side=None, event=None, patch=None, since=None, until=None, comp=None, player=None, agent=None,
                 ability=None, cls=None, phase=None, place=None, weapon="operator"):
        self.__dict__.update({k: v for k, v in locals().items() if k != "self"})

    def but(self, **changes):
        return Filters(**{**self.__dict__, **changes})


def games(store: Store, team, f: Filters):
    out = []
    for g in store.by_team.get(team, []):
        if (f.map and g["map"] != f.map) or (f.event and g["event"] != f.event) or (f.patch and g["patch"] != f.patch):
            continue
        if (f.since and g["date"][:10] < f.since) or (f.until and g["date"][:10] > f.until):
            continue
        if f.comp and ",".join(g["comps"][team]) != f.comp:
            continue
        out.append(g)
    return out


def options(store, team, f):
    """What each filter can still be set to, given the others."""
    count = lambda rows, key: [{"id": k, "n": n} for k, n in Counter(key(g) for g in rows).most_common()]
    out = {
        "maps": count(games(store, team, f.but(map=None, comp=None)), lambda g: g["map"]),
        "events": count(games(store, team, f.but(event=None, comp=None)), lambda g: g["event"]),
        "patches": sorted(count(games(store, team, f.but(patch=None, comp=None)), lambda g: g["patch"]), key=lambda o: [int(x) for x in o["id"].split(".") if x.isdigit()], reverse=True),
        "comps": count(games(store, team, f.but(comp=None)), lambda g: ",".join(g["comps"][team])),
    }
    players, agents = Counter(), Counter()
    for row in games(store, team, f):
        for p in store.game(row["id"])["players"].values():
            if p["team"] == team:
                players[p["name"]] += 1
                agents[p["agent"]] += 1
    out["players"] = [{"id": k, "n": n} for k, n in players.most_common()]
    out["agents"] = [{"id": k, "n": n} for k, n in agents.most_common()]
    return out


# ---------------------------------------------------------------- utility

def cluster(points):
    """Greedy spots: the busiest 4 m circle first, then the next busiest of what is left."""
    cells = defaultdict(list)
    for p in points:
        cells[math.floor(p["x"]), math.floor(p["y"])].append(p)
    near = [(i, j) for i in range(-SPOT, SPOT + 1) for j in range(-SPOT, SPOT + 1) if i * i + j * j <= SPOT * SPOT]
    spots = []
    while cells:
        best = max(cells, key=lambda c: len({p["round"] for i, j in near for p in cells.get((c[0] + i, c[1] + j), ())}))
        members = [p for i, j in near for p in cells.pop((best[0] + i, best[1] + j), ())]
        spots.append(members)
        if len(spots) >= 40:
            break
    return spots


def collect(store, team, f):
    """All of a team's casts that pass the filters, and the rounds they could have happened in.

    Utility used after the plant only counts when asked for (phase "post"): it answers another question, and it didn't
    last in the backtest. Leaving it out everywhere else keeps every screen on the same numbers."""
    found, rounds, plants = [], [], []
    for row in games(store, team, f):
        g = store.game(row["id"])
        mine = {pid: p for pid, p in g["players"].items() if p["team"] == team}
        if f.player:
            mine = {pid: p for pid, p in mine.items() if p["name"] == f.player}
        if f.agent:
            mine = {pid: p for pid, p in mine.items() if p["agent"] == f.agent}
        if not mine:
            continue
        agents = {p["agent"] for p in mine.values()}
        keys = {}
        for i, r in enumerate(g["rounds"]):
            if f.side and r["side"][team] != f.side:
                continue
            keys[i] = (g["id"], i)
            rounds.append({"key": keys[i], "map": g["map"], "side": r["side"][team], "won": r["win"] == team, "agents": agents, "series": g["series"],
                           "plant": store.site(g["map"], *r["plant"][1:]) if r["plant"] else None})
            if r["plant"] and r["side"][team] == "attacker":
                plants.append({"map": g["map"], "x": r["plant"][1], "y": r["plant"][2], "t": r["plant"][0], "won": r["win"] == team})
        for i, pid, ability, t, x, y, yaw in g["casts"]:
            if i not in keys or pid not in mine:
                continue
            cls = class_of(ability)
            post = bool(g["rounds"][i]["plant"]) and t > g["rounds"][i]["plant"][0]
            if (f.ability and ability != f.ability) or (f.cls and cls != f.cls) or post != (f.phase == "post") or (f.phase and not post and window(t) != f.phase):
                continue
            if f.place and store.zone(g["map"], round(x), round(y)) != f.place:
                continue
            found.append({"round": keys[i], "map": g["map"], "side": g["rounds"][i]["side"][team], "player": mine[pid]["name"], "agent": mine[pid]["agent"],
                          "ability": ability, "cls": cls, "t": t, "x": x, "y": y, "yaw": yaw})
    return found, rounds, plants


def describe(store, map_, members, rounds):
    """One spot -> what, where, who, when, how often, and what happened."""
    c = members[0]
    able = [r for r in rounds if c["agent"] in r["agents"] and r["map"] == map_]
    used = {p["round"] for p in members}
    x, y = (sum(p[a] for p in members) / len(members) for a in "xy")
    angles = [math.radians(store.turn(map_, p["yaw"])) for p in members]
    ax, ay = sum(map(math.cos, angles)) / len(angles), sum(map(math.sin, angles)) / len(angles)
    who, when = defaultdict(set), defaultdict(set)
    for p in members:
        who[p["player"]].add(p["round"])
        when[window(p["t"])].add(p["round"])
    with_, without = [r for r in able if r["key"] in used], [r for r in able if r["key"] not in used]
    look = store.ability(c["agent"], c["ability"])
    u, v = store.uv(map_, x, y)
    return {
        "id": f"{c['agent']}|{c['ability']}|{round(x)}|{round(y)}", "agent": c["agent"], "ability": c["ability"], "name": look["name"], "img": look["img"],
        "cls": c["cls"], "exact": c["ability"] in EXACT, "zone": store.zone(map_, round(x), round(y)), "x": round(x), "y": round(y), "u": u, "v": v,
        "aim": round(math.degrees(math.atan2(ay, ax))) if c["ability"] not in FROM_A_MAP and math.hypot(ax, ay) > 0.6 else None,
        "used": rate(len(used), len(able)), "strength": strength(len(used), len(able)), "maps": len({k[0] for k in used}),
        "players": [{"name": n, "n": len(s)} for n, s in sorted(who.items(), key=lambda i: -len(i[1]))],
        "when": [{"id": w[0], "n": len(when[w[0]])} for w in WINDOWS],
        "won": rate(sum(r["won"] for r in with_), len(with_)), "wonWithout": rate(sum(r["won"] for r in without), len(without)),
    }


def spot(store, map_, casts, rounds):
    """One place on the map: pin the busiest spot, but count the whole zone. The zone is where a player stood,
    because the average of several spots can fall in the zone next door."""
    out, top = describe(store, map_, casts, rounds), describe(store, map_, cluster(casts)[0], rounds)
    drawn = wall(store, map_, casts)
    if drawn:
        # Pin the usual wall itself. The average of several directions is a wall nobody placed.
        c = drawn.pop("usual")
        u, v = store.uv(map_, c["x"], c["y"])
        top = {"x": round(c["x"]), "y": round(c["y"]), "u": u, "v": v, "aim": round(store.turn(map_, c["yaw"]))}
    return {**out, "wall": drawn, "zone": store.zone(map_, round(casts[0]["x"]), round(casts[0]["y"])), **{k: top[k] for k in ("x", "y", "u", "v", "aim")}}


def wall(store, map_, casts):
    """The different walls placed from here, the usual one first. One place can hide several: the same corner, aimed another way.
    Nobody throws it exactly the same twice, so first the throws that end within 10 m of each other make a setup, and then
    every throw joins the nearest setup it is within 15 m of. `line` is the most typical throw."""
    long = WALLS.get(casts[0]["ability"])
    if not long:
        return None
    left = [(c, (c["x"], c["y"]), (c["x"] + long * math.cos(math.radians(c["yaw"])), c["y"] + long * math.sin(math.radians(c["yaw"])))) for c in casts]
    every, middles = list(left), []
    apart = lambda a, b: math.dist(a[2], b[2]) if math.dist(a[1], b[1]) <= SPOT else math.inf
    while left:
        alike = [[b for b in left if apart(a, b) <= 10] for a in left]
        best = max(range(len(left)), key=lambda i: len(alike[i]))
        # A few stray throws next to a setup belong to it, rather than being a setup of their own.
        if not any(apart(left[best], m) <= 15 for m in middles):
            middles.append(left[best])
        left = [b for b in left if b not in alike[best]]
    members = [[] for _ in middles]
    for t in every:
        near = min(range(len(middles)), key=lambda i: apart(t, middles[i]))
        members[near if apart(t, middles[near]) < math.inf else 0].append(t)
    line = lambda t: [*store.uv(map_, *t[1]), *store.uv(map_, *t[2])]
    found = sorted(zip(middles, members), key=lambda f: -len({t[0]["round"] for t in f[1]}))
    return {"setups": [{"line": line(m), "n": len({t[0]["round"] for t in ts}), "toward": store.zone(map_, round(m[2][0]), round(m[2][1])), "throws": [line(t) for t in ts]} for m, ts in found if ts],
            "of": len({c["round"] for c in casts}), "usual": found[0][0][0]}


def heat(store, map_, points, size=2):
    """Distinct rounds per 2 m cell."""
    cells = defaultdict(set)
    for p in points:
        cells[math.floor(p["x"] / size), math.floor(p["y"] / size)].add(p["round"])
    out = [[*store.uv(map_, (i + 0.5) * size, (j + 0.5) * size), len(s)] for (i, j), s in cells.items()]
    return {"cells": out, "max": max((c[2] for c in out), default=0), "size": abs(size * store.riot["maps"][map_]["xm"])}


def utility(store, team, f, places=8):
    """Each ability, and the places it was used from in two or more rounds. Places are zones, counted the way key habits are."""
    found, rounds, plants = collect(store, team, f)
    groups = defaultdict(lambda: defaultdict(list))
    for c in found:
        groups[c["agent"], c["ability"]][store.zone(f.map, round(c["x"]), round(c["y"]))].append(c)
    abilities = []
    for (agent, ability), zones in groups.items():
        k = len({c["round"] for g in zones.values() for c in g})
        if k < 2:
            continue
        often = sorted((g for g in zones.values() if len({c["round"] for c in g}) >= 2), key=lambda g: -len({c["round"] for c in g}))[:places]
        abilities.append({"agent": agent, "ability": ability, **store.ability(agent, ability), "cls": class_of(ability), "exact": ability in EXACT, "used": rate(k, sum(agent in r["agents"] for r in rounds)),
                          "places": [{**s, "id": f"{agent}|{ability}|{s['zone']}"} for s in (spot(store, f.map, g, rounds) for g in often)]})
    sites = Counter(store.site(f.map, p["x"], p["y"]) for p in plants)
    return {
        "rounds": len(rounds), "maps": len({r["key"][0] for r in rounds}), "casts": len(found), "heat": heat(store, f.map, found),
        "abilities": sorted(abilities, key=lambda a: -a["used"]["k"]),
        "plants": {"points": [[*store.uv(f.map, p["x"], p["y"]), p["won"]] for p in plants],
                   "sites": [{"site": s, **rate(n, len(plants)), "won": rate(sum(p["won"] for p in plants if store.site(f.map, p["x"], p["y"]) == s), n)} for s, n in sites.most_common()]},
    }


# ---------------------------------------------------------------- Operator / Odin

def dwell(track, end):
    """Turn position samples into (start, seconds, x, y). A sample is trusted for at most 8 s."""
    out = []
    for i, (t, x, y) in enumerate(track):
        until = track[i + 1][0] if i + 1 < len(track) else end
        if until > t:
            out.append((t, min(until - t, 8), x, y))
    return out


def operator(store, team, f):
    rounds, holds, kills = [], [], []
    for row in games(store, team, f):
        g = store.game(row["id"])
        mine = {pid: p for pid, p in g["players"].items() if p["team"] == team}
        if f.agent and f.agent not in {p["agent"] for p in mine.values()}:
            continue
        if f.player and f.player not in {p["name"] for p in mine.values()}:
            continue
        for i, r in enumerate(g["rounds"]):
            if f.side and r["side"][team] != f.side:
                continue
            held = [x for x in r["guns"] if x["w"] == f.weapon and x["p"] in mine
                    and f.agent in (None, mine[x["p"]]["agent"]) and f.player in (None, mine[x["p"]]["name"])]
            key = (g["id"], i)
            rounds.append({"key": key, "held": bool(held), "won": r["win"] == team, "n": r["n"], "eco": r["eco"].get(team, 0), "map": g["map"],
                           "event": g["event"], "date": g["date"], "side": r["side"][team], "first": r["first"] == team})
            for x in held:
                p, end = mine[x["p"]], x["died"] if x["died"] is not None else r["len"]
                holds.append({"round": key, "map": g["map"], "side": r["side"][team], "player": p["name"], "agent": p["agent"], "kept": x["kept"], "event": g["event"],
                              "eco": r["eco"].get(team, 0), "dwell": dwell(x["track"], end), "won": r["win"] == team})
            for pid, w, t, x, y, vx, vy in r["kills"]:
                if w == f.weapon and pid in mine and f.agent in (None, mine[pid]["agent"]) and f.player in (None, mine[pid]["name"]):
                    kills.append({"round": key, "map": g["map"], "player": mine[pid]["name"], "t": t, "x": x, "y": y, "vx": vx, "vy": vy})
    have = [r for r in rounds if r["held"]]
    count = lambda key: Counter(key(h) for h in holds)
    out = {
        "rounds": len(rounds), "held": rate(len(have), len(rounds)),
        "bought": rate(sum(not h["kept"] for h in holds), len(holds)),
        "eco": round(sum(h["eco"] for h in holds) / len(holds)) if holds else None,
        "won": rate(sum(r["won"] for r in have), len(have)), "wonWithout": rate(sum(r["won"] for r in rounds if not r["held"]), len(rounds) - len(have)),
        "firstKill": rate(sum(r["first"] for r in have), len(have)), "kills": len(kills),
        "players": [{"id": k, **rate(n, len(holds)), "kills": sum(x["player"] == k for x in kills)} for k, n in count(lambda h: h["player"]).most_common()],
        "agents": [{"id": k, **rate(n, len(holds))} for k, n in count(lambda h: h["agent"]).most_common()],
        "byMap": [], "byEvent": [],
    }
    for name, field in (("byMap", "map"), ("byEvent", "event")):
        for k in dict.fromkeys(r[field] for r in rounds):
            some = [r for r in rounds if r[field] == k]
            holders = Counter(h["player"] for h in holds if h[field] == k)
            out[name].append({"id": k, **rate(sum(r["held"] for r in some), len(some)), "holders": [{"id": p, "n": n} for p, n in holders.most_common(4)]})
    if f.map:
        out.update(positions(store, f.map, holds))
        out["shots"] = [[*store.uv(f.map, k["x"], k["y"]), *store.uv(f.map, k["vx"], k["vy"]), k["t"], k["player"]] for k in kills]
    return out


def positions(store, map_, holds):
    """Where the weapon is held in each part of the round: the zone the holder spent most time in."""
    windows, points = [], []
    for name, lo, hi in WINDOWS[1:]:
        zones, stance, seen = Counter(), Counter(), 0
        for h in holds:
            time, forward, known = Counter(), 0, 0
            for t, s, x, y in h["dwell"]:
                s = min(t + s, hi) - max(t, lo)
                if s <= 0:
                    continue
                cell = math.floor(x), math.floor(y)
                time[store.zone(map_, *cell)] += s
                share = store.attack_share(map_, *cell)
                if share is not None:
                    known += s
                    forward += s * (share >= FORWARD)
                points.append({"x": x, "y": y, "s": s, "phase": name})
            if time:
                seen += 1
                zones[time.most_common(1)[0][0]] += 1
                if h["side"] == "defender" and known:
                    stance["forward" if forward / known >= 0.5 else "passive"] += 1
        windows.append({"id": name, "n": seen, "zones": [{"zone": z, **rate(n, seen)} for z, n in zones.most_common(5)],
                        "forward": rate(stance["forward"], sum(stance.values()))})
    cells = defaultdict(float)
    for p in points:
        cells[p["phase"], math.floor(p["x"] / 2), math.floor(p["y"] / 2)] += p["s"]
    maps = {}
    for name in ["All"] + [w[0] for w in WINDOWS[1:]]:
        total = defaultdict(float)
        for (phase, i, j), s in cells.items():
            if name in ("All", phase):
                total[i, j] += s
        out = [[*store.uv(map_, i * 2 + 1, j * 2 + 1), round(s, 1)] for (i, j), s in total.items()]
        maps[name] = {"cells": out, "max": max((c[2] for c in out), default=0), "size": abs(2 * store.riot["maps"][map_]["xm"])}
    return {"windows": windows, "heat": maps}


# ---------------------------------------------------------------- report

def report(store, team, f):
    maps, players = defaultdict(lambda: defaultdict(int)), defaultdict(lambda: defaultdict(int))
    comps, agents, last = defaultdict(Counter), defaultdict(Counter), {}
    total = Counter()
    for row in games(store, team, f):
        g, m = store.game(row["id"]), maps[row["map"]]
        m["n"] += 1
        m["won"] += g["winner"] == team
        comps[row["map"]][",".join(row["comps"][team])] += 1
        last[row["map"]] = row["date"][:10]
        for r in g["rounds"]:
            won, side = r["win"] == team, r["side"][team][:3]
            m[side] += 1
            m[side + "Won"] += won
            total["rounds"] += 1
            if r["n"] in PISTOLS:
                m["pis"] += 1
                m["pisWon"] += won
                total["pis" + side] += 1
                total["pis" + side + "Won"] += won
            if r["first"]:
                total["first"] += r["first"] == team
                total["firstOf"] += 1
                total["conv"] += won and r["first"] == team
                total["back"] += won and r["first"] != team
            if r["plant"]:
                total["plant" + side] += 1
                total["plant" + side + "Won"] += won
        for p in g["players"].values():
            if p["team"] == team:
                q = players[p["name"]]
                agents[p["name"]][p["agent"]] += 1
                q["maps"] += 1
                q["rounds"] += len(g["rounds"])
                for k in ("k", "d", "a", "dmg", "fk"):
                    q[k] += p[k]
    t = total
    return {
        "team": team, "name": store.name(team), "games": sum(m["n"] for m in maps.values()), "rounds": t["rounds"],
        "maps": sorted(({"map": k, "played": m["n"], "won": rate(m["won"], m["n"]), "attack": rate(m["attWon"], m["att"]), "defense": rate(m["defWon"], m["def"]),
                         "pistol": rate(m["pisWon"], m["pis"]), "last": last[k], "comps": [{"agents": c.split(","), "n": n} for c, n in comps[k].most_common(3)]}
                        for k, m in maps.items()), key=lambda m: -m["played"]),
        "facts": [
            {"label": "First kill", **rate(t["first"], t["firstOf"])}, {"label": "Win after first kill", **rate(t["conv"], t["first"])},
            {"label": "Win after losing first player", **rate(t["back"], t["firstOf"] - t["first"])},
            {"label": "Attack pistols", **rate(t["pisattWon"], t["pisatt"])}, {"label": "Defense pistols", **rate(t["pisdefWon"], t["pisdef"])},
            {"label": "Win after planting", **rate(t["plantattWon"], t["plantatt"])}, {"label": "Retakes won", **rate(t["plantdefWon"], t["plantdef"])},
        ],
        "players": sorted(({"name": n, "maps": q["maps"], "agents": [{"id": a, "n": c} for a, c in agents[n].most_common(4)], "kd": round(q["k"] / max(1, q["d"]), 2),
                            "kpr": round(q["k"] / q["rounds"], 2), "dpr": round(q["dmg"] / q["rounds"]), "fk": rate(q["fk"], q["rounds"])}
                           for n, q in players.items()), key=lambda p: -p["maps"]),
    }
