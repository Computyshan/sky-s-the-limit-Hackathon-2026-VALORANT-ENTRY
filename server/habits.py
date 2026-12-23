"""What a team does more than everyone else, and how likely that is to last.

The same counting runs for one team's filtered matches and for all teams (pipeline/baseline.py), so the
two are always comparable. pipeline/backtest.py checks the rules here against later matches."""
from collections import Counter

from .abilities import SENTINELS, class_of

PISTOLS = (1, 13)
EARLY, LEAD = 30, 8   # seconds: utility only counts as a sign of the site if it comes this early, and this long before the plant
SETUP = 5             # seconds: a sentinel's utility placed by now shows which area they play
SHIFT = 0.15         # how much likelier than usual a site has to get before utility counts as pointing to it
# Small samples exaggerate. Every rate is pulled toward the other teams as if this many of their rounds were added.
# The values are the ones that best predicted later matches in the backtest.
PULL = {"use": 60, "anchor": 60, "gun": 40, "cue": 60}
# How far above the other teams a habit has to be, in the pulled rate, to be called strong, fair or thin.
LEVELS = [("strong", 0.20), ("fair", 0.10), ("thin", 0.06)]


def seen(store, g, team, side):
    """One map -> [(round index, situations, features)] for the rounds a team played on this side.

    A feature is a tuple starting with its kind. `situation(feature)` is what had to be true for it to happen at all."""
    agents = {p["agent"] for p in g["players"].values() if p["team"] == team}
    casts, out = {}, []
    for i, pid, ability, t, x, y, _ in g["casts"]:
        p = g["players"][pid]
        if p["team"] == team:
            casts.setdefault(i, []).append((p["agent"], ability, t, store.zone(g["map"], round(x), round(y))))
    for i, r in enumerate(g["rounds"]):
        if r["side"][team] != side:
            continue
        planted = r["plant"][0] if r["plant"] else None
        site = store.site(g["map"], *r["plant"][1:]) if r["plant"] else None
        can = {("use", a) for a in agents}
        did, setup = set(), {}
        for agent, ability, t, zone in casts.get(i, []):
            cls = class_of(ability)
            if cls == "placeable" and agent in SENTINELS and t <= SETUP:
                setup.setdefault(agent, []).append(zone.split(" ")[0])
            # On the way out of spawn there is nothing to play around, and after the plant teams showed no lasting habits.
            if cls == "other" or zone.endswith("Spawn") or (planted is not None and t > planted):
                continue
            did.add(("use", agent, ability, zone))
            if side == "attacker" and planted is not None and t <= min(EARLY, planted - LEAD):
                can.add(("cue", agent, ability, zone))
                did.add(("cue", agent, ability, zone, site))
        if side == "defender":
            for agent, areas in setup.items():
                area, n = Counter(areas).most_common(1)[0]
                can.add(("anchor", agent))
                if n * 2 > len(areas) and area in ("A", "B", "C", "Mid"):
                    did.add(("anchor", agent, area))
        if r["plant"]:
            can.add(("planted",))
            did.add(("planted", site))
        if r["n"] not in PISTOLS:
            can.add(("gun",))
            mine = {x["w"] for x in r["guns"] if g["players"][x["p"]]["team"] == team}
            did |= {("gun", w) for w in mine}
        out.append((i, can, did))
    return out


def situation(feature):
    return {"use": feature[:2], "anchor": feature[:2], "gun": feature[:1], "planted": feature[:1], "cue": feature[:4]}[feature[0]]


def tally(rows):
    can, did = Counter(), Counter()
    for _, c, d in rows:
        can.update(c)
        did.update(d)
    return can, did


def pulled(k, n, others, kind):
    """Our best guess for the next matches."""
    return (k + PULL[kind] * others) / (n + PULL[kind])


def level(gap):
    return next((name for name, least in LEVELS if gap >= least), None)


def standouts(can, did, others_can, others_did):
    """Features this team shows clearly more often than the others, biggest difference first."""
    out = []
    for f, k in did.items():
        if f[0] not in ("use", "anchor", "gun"):
            continue
        n, m = can[situation(f)], others_can[situation(f)]
        if k < 5 or n < 12 or m < 60:
            continue
        others = others_did[f] / m
        expect = pulled(k, n, others, f[0])
        if level(expect - others):
            out.append({"feature": f, "k": k, "n": n, "others": others, "expect": expect, "gap": expect - others})
    return sorted(out, key=lambda h: -h["gap"])


def site_sign(can, did, others_can, others_did, cue):
    """Where the plant goes after this early utility -> (site, best guess, usual share, plants seen), or None if too rare to say.
    The site is the one it points to, or simply the likeliest when it points nowhere.

    Teams differ far less here than a handful of plants suggests, so other teams' plants count for most of the guess."""
    n, m, planted = can[("cue", *cue)], others_can[("cue", *cue)], can[("planted",)]
    if n < 5 or m < 15 or planted < 10:
        return None
    sites = {f[1] for f in did if f[0] == "planted"}
    guess = {s: pulled(did[("cue", *cue, s)], n, others_did[("cue", *cue, s)] / m, "cue") for s in sites}
    usual = {s: did[("planted", s)] / planted for s in sites}
    site = max(sorted(sites), key=lambda s: guess[s] - usual[s])
    if guess[site] - usual[site] < SHIFT:
        site = max(sorted(sites), key=lambda s: guess[s])
    return site, guess[site], usual[site], n


def everyone(store, rows):
    """map|side -> team -> [situations, features], over the given index rows. Tuples become "a|b" so it fits in JSON."""
    out = {}
    for row in rows:
        g = store.game(row["id"])
        for team in g["teams"]:
            for side in ("attacker", "defender"):
                can, did = tally(seen(store, g, team, side))
                mine = out.setdefault(f"{g['map']}|{side}", {}).setdefault(team, [Counter(), Counter()])
                mine[0].update({"|".join(k): v for k, v in can.items()})
                mine[1].update({"|".join(k): v for k, v in did.items()})
    return out
