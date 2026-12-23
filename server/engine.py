"""Tendencies: every number returned here carries the rounds it was counted from."""
import math
from collections import Counter, defaultdict

from .abilities import CLASS_NAMES, CLEARS, VERSUS_OP, class_of
from .store import Store

# Open-ended, because a technical pause can put a buy phase more than 1000 seconds before the round.
WINDOWS = [("Setup", -math.inf, 0), ("0-20s", 0, 20), ("20-40s", 20, 40), ("40s+", 40, math.inf)]
SPOT = 4         # metres: casts closer than this count as the same spot
FORWARD = 0.25   # a defender is "forward" where at least this share of early-round presence is attackers
PISTOLS = (1, 13)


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


def text(k, n):
    return f"{k}/{n} rounds ({round(100 * k / n)}%)" if n else "no rounds"


class Filters:
    def __init__(self, map=None, side=None, event=None, patch=None, since=None, until=None, comp=None, player=None, agent=None,
                 ability=None, cls=None, phase=None, weapon="operator"):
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
    """All of a team's casts that pass the filters, and the rounds they could have happened in."""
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
            if (f.ability and ability != f.ability) or (f.cls and cls != f.cls) or (f.phase and window(t) != f.phase):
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
        "cls": c["cls"], "zone": store.zone(map_, round(x), round(y)), "x": round(x), "y": round(y), "u": u, "v": v,
        "aim": round(math.degrees(math.atan2(ay, ax))) if math.hypot(ax, ay) > 0.6 else None,
        "used": rate(len(used), len(able)), "strength": strength(len(used), len(able)), "maps": len({k[0] for k in used}),
        "players": [{"name": n, "n": len(s)} for n, s in sorted(who.items(), key=lambda i: -len(i[1]))],
        "when": [{"id": w[0], "n": len(when[w[0]])} for w in WINDOWS],
        "won": rate(sum(r["won"] for r in with_), len(with_)), "wonWithout": rate(sum(r["won"] for r in without), len(without)),
    }


def heat(store, map_, points, size=2):
    """Distinct rounds per 2 m cell."""
    cells = defaultdict(set)
    for p in points:
        cells[math.floor(p["x"] / size), math.floor(p["y"] / size)].add(p["round"])
    out = [[*store.uv(map_, (i + 0.5) * size, (j + 0.5) * size), len(s)] for (i, j), s in cells.items()]
    return {"cells": out, "max": max((c[2] for c in out), default=0), "size": abs(size * store.riot["maps"][map_]["xm"])}


def utility(store, team, f, limit=60):
    found, rounds, plants = collect(store, team, f)
    groups = defaultdict(list)
    for c in found:
        groups[c["agent"], c["ability"]].append(c)
    spots = [describe(store, f.map, m, rounds) for g in groups.values() for m in cluster(g)]
    spots = sorted((s for s in spots if s["used"]["k"] >= 2), key=lambda s: -s["used"]["k"])
    abilities = Counter()
    for (agent, ability), g in groups.items():
        abilities[agent, ability] = len({c["round"] for c in g})
    sites = Counter(store.site(f.map, p["x"], p["y"]) for p in plants)
    return {
        "rounds": len(rounds), "maps": len({r["key"][0] for r in rounds}), "casts": len(found), "heat": heat(store, f.map, found), "spots": spots[:limit],
        "abilities": [{"agent": a, "ability": b, **store.ability(a, b), "cls": class_of(b), "n": n} for (a, b), n in abilities.most_common()],
        "classes": [{"id": k, "name": n, "n": len({c["round"] for c in found if c["cls"] == k})} for k, n in CLASS_NAMES.items()],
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


# ---------------------------------------------------------------- insights

WEIGHT = {"placeable": 1.0, "recon": 0.8, "smoke": 0.6, "stall": 0.7, "flash": 0.65}


def toolbox(store, us, map_, table):
    """Which of our own agents on this map bring utility from `table`, by maps played."""
    rows = store.by_team.get(us, []) if us else []
    rows = [g for g in rows if g["map"] == map_]
    picks = Counter(a for g in rows for a in g["comps"][us])
    return [{"agent": a, "n": n, "of": len(rows), "abilities": [store.ability(a, b)["name"] for b in table[a]]} for a, n in picks.most_common() if a in table][:2]


def tools_text(store, us, map_, table, verb):
    kit = toolbox(store, us, map_, table)
    if not kit:
        return None
    parts = [f"{' or '.join(t['abilities'])} ({store.riot['agents'][t['agent']]['name']}, played in {t['n']} of our {t['of']} maps here)" for t in kit]
    return f"{verb} with {', or '.join(parts)}."


def insights(store, team, us, f, limit=12):
    self_scout = team == us or not us
    cards, teams = [], store.name(team)
    for map_ in [f.map] if f.map else list(dict.fromkeys(g["map"] for g in games(store, team, f))):
        fm = f.but(map=map_)
        found, rounds, plants = collect(store, team, fm)
        sides = [f.side] if f.side else ["defender", "attacker"]
        for side in sides:
            here = [r for r in rounds if r["side"] == side]
            zones = defaultdict(list)
            for c in found:
                if c["side"] == side and c["cls"] in WEIGHT:
                    zones[c["agent"], c["ability"], store.zone(map_, round(c["x"]), round(c["y"]))].append(c)
            usual = Counter(r["plant"] for r in here if r["plant"])
            for (agent, ability, zone), casts in zones.items():
                if zone.endswith("Spawn"):  # placed on the way out: no zone to play around
                    continue
                able = [r for r in here if agent in r["agents"]]
                used = {c["round"] for c in casts}
                k, n = len(used), len(able)
                if k < 6 or n < 12 or k / n < 0.3 or len({r[0] for r in used}) < 2:
                    continue
                base = store.baseline.get(f"{map_}|{side}|{agent}|{ability}")
                league = base["zones"].get(zone, 0) / base["rounds"] if base else None
                lift = min(3, (k / n) / league) if league else 1
                spot = describe(store, map_, casts, here)
                top = describe(store, map_, cluster(casts)[0], here)  # pin the busiest spot, count the whole zone
                spot.update({key: top[key] for key in ("x", "y", "u", "v", "aim")}, zone=zone)
                cards.append({"kind": "utility", "map": map_, "side": side, "score": wilson(k, n) * WEIGHT[casts[0]["cls"]] * (0.5 + lift / 2), "zone": zone,
                              "title": f"{store.riot['agents'][agent]['name']} {spot['name']} from {zone}", "rate": rate(k, n), "strength": strength(k, n),
                              "maps": len({r[0] for r in used}), "league": round(100 * league) if league is not None else None, "spot": spot, "cls": casts[0]["cls"],
                              "counter": utility_counter(store, us, map_, side, zone, casts[0]["cls"], [r for r in able if r["key"] in used], usual, self_scout)})
        if f.side in (None, "attacker") and len(plants) >= 12:
            sites = Counter(store.site(map_, p["x"], p["y"]) for p in plants)
            site, k = sites.most_common(1)[0]
            even = 1 / len({z["name"] for z in store.riot["maps"][map_]["zones"] if z["name"].endswith(" Site")})
            if k / len(plants) >= even + 0.12:
                won = sum(p["won"] for p in plants if store.site(map_, p["x"], p["y"]) == site)
                u, v = store.uv(map_, *(sum(p[a] for p in plants if store.site(map_, p["x"], p["y"]) == site) / k for a in "xy"))
                cards.append({"kind": "plant", "map": map_, "side": "attacker", "score": wilson(k, len(plants)) * 0.9, "zone": f"{site} Site", "title": f"Plants on {site}",
                              "rate": rate(k, len(plants)), "unit": "plants", "strength": strength(k, len(plants)), "maps": len({r["key"][0] for r in rounds}), "at": [u, v],
                              "counter": {"text": f"Hit {'other sites' if even < 0.5 else 'the other site'} more often so defenders can't lean {site}." if self_scout
                                          else f"Keep retake and stall utility for {site}, and make them prove they'll go elsewhere.",
                                          "evidence": f"They won {won} of {k} rounds after planting {site}."}})
        cards += operator_cards(store, team, us, fm, self_scout)
    cards.sort(key=lambda c: -c["score"])
    # One card per ability and side, and a share for each kind, so a single habit can't fill the page.
    share = {"utility": limit - 4, "operator": 3, "plant": 1}
    seen, out = Counter(), []
    for c in cards:
        key = (c["map"], c["side"], c["kind"], (c.get("spot") or {}).get("ability"))
        per_map = (c["map"], c["side"])
        if seen[key] or seen[c["kind"]] >= share[c["kind"]] or (c["kind"] == "utility" and not f.map and seen[per_map] >= 2):
            continue
        seen[c["kind"]] += 1
        seen[key] += 1
        seen[per_map] += 1
        out.append(c)
    for i, c in enumerate(out[:limit]):
        c["id"] = f"{team}-{i}"
        c["score"] = round(c["score"], 3)
    return {"team": teams, "self": self_scout, "cards": out[:limit]}


def utility_counter(store, us, map_, side, zone, cls, rounds, usual, self_scout):
    """A suggestion plus the rounds behind it. The suggestion is a rule; the evidence is counted.

    `usual` is where plants go in all of the team's rounds on this side, so a site is only
    called out when this habit shifts it, not when the team simply favours that site."""
    planted = [r for r in rounds if r["plant"]]
    sites = Counter(r["plant"] for r in planted)
    area = zone.split(" ")[0]
    if side == "defender":
        # r["won"] is the scouted (defending) team, so attackers won the others.
        beat = {s: rate(sum(not r["won"] for r in planted if r["plant"] == s), n) for s, n in sites.items()}
        evidence = "; ".join(f"attackers won {b['k']} of {b['n']} after planting {s}" for s, b in sorted(beat.items())) or "no plants"
        if self_scout:
            text = "Vary this setup or move it: opponents can plan for it in advance."
        else:
            text = {"placeable": tools_text(store, us, map_, CLEARS, f"Clear {zone} from range") or f"Clear {zone} with utility before anyone walks in.",
                    "stall": f"Expect to be slowed at {zone}: leave time for a second push.", "smoke": f"Wait out the smoke near {zone} rather than pushing through it.",
                    "recon": f"Expect early info from {zone}: break it or fake the first contact.", "flash": f"Expect a flash from {zone}: don't hold the angle alone."}[cls]
            here = beat.get(area)
            # Attackers win most rounds once they plant, so only a clear gap between sites means anything.
            better = [s for s, b in beat.items() if here and here["n"] >= 8 and b["n"] >= 8 and b["pct"] >= here["pct"] + 15]
            if better:
                text += f" Finishing on {better[0]} has worked better against it than {area}."
        return {"text": text, "evidence": f"In these {len(rounds)} rounds: {evidence}."}
    if len(planted) < 10:
        return {"text": "Note it, but don't build a call around it.", "evidence": f"Only {len(planted)} of these {len(rounds)} rounds had a plant, too few to read the site."}
    shift = lambda s: sites[s] / len(planted) - usual[s] / sum(usual.values())
    site = max(sites, key=shift)
    if shift(site) < 0.15:
        site = sites.most_common(1)[0][0]
    evidence = f"{sites[site]} of {len(planted)} plants in these rounds were on {site} ({round(100 * sites[site] / len(planted))}%), against {round(100 * usual[site] / sum(usual.values()))}% in all their attack rounds here."
    if shift(site) >= 0.15:
        text = f"Sometimes finish elsewhere after this: it points to {site}." if self_scout else f"Treat it as a sign {site} is more likely, and be ready to rotate."
    else:
        text = "Safe to keep: it doesn't reveal the site." if self_scout else "Don't rotate on this alone: it doesn't reveal the site."
    return {"text": text, "evidence": evidence}


def operator_cards(store, team, us, f, self_scout):
    out = []
    for weapon in ("operator", "odin"):
        for side in [f.side] if f.side else ["defender", "attacker"]:
            o = operator(store, team, f.but(side=side, weapon=weapon))
            if o["held"]["k"] < 6 or not o["players"]:
                continue
            main, early, late = o["players"][0], o["windows"][0], o["windows"][1]
            if not early["zones"] or early["n"] < 5:
                continue
            z = early["zones"][0]
            if z["k"] < 5:
                continue
            later = next((x for x in late["zones"] if x["zone"] == z["zone"]), {"k": 0, "n": late["n"], "pct": 0 if late["n"] else None})
            name = weapon.title()
            evidence = (f"{main['id']} has it in {main['k']} of {main['n']} {name} rounds. Position known early in {early['n']} of them. At {z['zone']}: "
                        f"{z['k']}/{z['n']} at 0-20s" + (f", {later['k']}/{later['n']} at 20-40s." if later["n"] else "."))
            if self_scout:
                advice = f"Change the first angle: {z['zone']} is where opponents will look."
            elif later["pct"] is not None and later["pct"] <= z["pct"] - 20:
                advice = f"Avoid {z['zone']} in the first 20 seconds. The angle is usually left after that."
            else:
                advice = f"Don't peek {z['zone']} without utility."
            tools = None if self_scout else tools_text(store, us, f.map, VERSUS_OP, "Cross or fight it")
            zone = next(q for q in store.riot["maps"][f.map]["zones"] if q["name"] == z["zone"])
            out.append({"kind": "operator", "weapon": weapon, "map": f.map, "side": side, "score": wilson(z["k"], z["n"]) * 1.1, "zone": z["zone"],
                        "title": f"{name} held at {z['zone']} early", "rate": rate(z["k"], z["n"]), "strength": strength(z["k"], z["n"]), "maps": sum(1 for _ in games(store, team, f)),
                        "at": list(store.uv(f.map, zone["x"], zone["y"])), "forward": early["forward"] if side == "defender" else None,
                        "counter": {"text": " ".join(filter(None, [advice, tools])), "evidence": evidence}})
    return out
