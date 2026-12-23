"""The habits that set a team apart on one map, each with an answer.

server/habits.py decides what counts as a habit. The advice here is written rules, filled in with counted numbers.
It leaves out win rates "with and without" a habit: in the backtest a 23 point difference shrank to 4 in later matches."""
from collections import Counter, defaultdict

from . import habits
from .abilities import CLEARS, NEAR, NOT_BREAKABLE, VERSUS_OP, WATCH, class_of
from .engine import cluster, collect, describe, games, operator, rate

PER_AGENT = 2      # cards about one agent, so a single player can't fill the page
WEAK_UNTIL = 3     # early signs are only shown while there are fewer cards than this
OUR_PICK = 0.25    # only suggest utility from agents we bring to at least this share of our maps here


def names(items, word="or"):
    items = list(items)
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} {word} {items[-1]}"


def tools(store, us, map_, table):
    """Our own utility for the job, from agents we actually play on this map."""
    rows = [g for g in store.by_team.get(us, []) if g["map"] == map_] if us else []
    picks = Counter(a for g in rows for a in g["comps"][us])
    if len(rows) < 2:
        return None   # one map says nothing about what we usually bring
    ours = [(a, n) for a, n in picks.most_common() if a in table and n >= OUR_PICK * len(rows)][:2]
    return names(f"{names(store.ability(a, b)['name'] for b in table[a])} ({store.riot['agents'][a]['name']}, in {n} of our {len(rows)} maps here)" for a, n in ours) if ours else None


def timing(casts):
    """When it usually happens: the middle half of the first uses in each round."""
    first = {}
    for c in casts:
        first[c["round"]] = min(c["t"], first.get(c["round"], c["t"]))
    t = sorted(first.values())
    early, late = round(t[len(t) // 4]), round(t[len(t) * 3 // 4])
    if late <= 0:
        return "setup", "before the round starts"
    if late <= 3:
        return "early", "right at the start"
    if late - early > 35:
        return "any", "at no fixed time"
    if early <= 0:
        return "early", f"in the first {late} seconds"
    return "window", f"{early} to {late} seconds in" if late > early else f"about {late} seconds in"


def points_to(sign):
    """The site this utility gives away, if it does."""
    return sign[0] if sign and sign[1] - sign[2] >= habits.SHIFT and sign[1] >= 0.5 else None


def use_answer(store, us, map_, side, agent, ability, zone, casts, sign, self_scout):
    who, what, cls = store.riot["agents"][agent]["name"], store.ability(agent, ability)["name"], class_of(ability)
    kind, when = timing(casts)
    if side == "attacker":
        points = sign and sign[1] - sign[2] >= habits.SHIFT
        if self_scout:
            text = f"It hints at {sign[0]}. Show it sometimes and finish elsewhere." if points else "Safe to keep: it doesn't give away the site."
        else:
            text = f"It watches for pushes: you'll be spotted coming through {zone} until it's broken. " if ability in WATCH and not zone.endswith(" Site") else ""
            if points_to(sign):
                text += f"Lean {sign[0]} when you see it: about {round(100 * sign[1])}% of plants go there, against {round(100 * sign[2])}% usually."
            elif points:
                text += f"{sign[0]} gets likelier when you see it, about {round(100 * sign[1])}% of plants against {round(100 * sign[2])}% usually, but it isn't the favorite."
            elif sign:
                text += "Don't rotate for it: it doesn't tell you the site."
            else:
                text += f"It comes {when}. Too few plants followed it to say where it leads."
        return text.strip()
    if self_scout:
        return f"Move it in some rounds, or place it later. Opponents can plan for {zone}." if cls == "placeable" else f"Change the spot or the timing in some rounds. It usually comes {when}." if kind in ("early", "window") else f"Use it from somewhere other than {zone} in some rounds."
    if ability in NOT_BREAKABLE:
        return NOT_BREAKABLE[ability].format(who=who, zone=zone)
    if cls == "placeable":
        ours = tools(store, us, map_, CLEARS)
        return f"Break it before you go in: {ours}." if ours else "Bait it or shoot it before you go in."
    if kind == "setup":
        # The data has where the player stood, not where it landed, so don't pretend to know.
        return f"It goes out before the round starts, so expect the same one every time. Watch one replay to see where it lands from {zone}, then plan around that."
    if kind == "any":
        return f"It comes at no fixed time. Keep something back for it when you're near {zone}."
    if cls == "recon":
        return f"It comes {when}. Hold back until it's used, then move."
    if cls == "flash":
        return f"It comes {when}. Don't hold an angle toward {zone} alone at that point."
    if cls == "stall":
        return f"It comes {when}. Make noise to draw it out, wait for it to end, then go."
    return f"That puts {who} at {zone} {when}. Contest it with two players, or go where {who} can't help in time."


def spot(store, map_, casts, rounds):
    """Pin the busiest spot, but count the whole zone."""
    out, top = describe(store, map_, casts, rounds), describe(store, map_, cluster(casts)[0], rounds)
    return {**out, **{k: top[k] for k in ("x", "y", "u", "v", "aim")}}


def use_card(store, us, map_, side, h, found, rounds, sign, self_scout):
    _, agent, ability, zone = h["feature"]
    casts = [c for c in found if (c["agent"], c["ability"]) == (agent, ability) and not c["post"] and store.zone(map_, round(c["x"]), round(c["y"])) == zone]
    where = "at" if ability in NEAR else "from"
    notes = [["When", timing(casts)[1].capitalize()]]
    if side == "attacker" and sign:
        notes.append(["Plants after it", f"Best guess {round(100 * sign[1])}% on {sign[0]}, usually {round(100 * sign[2])}%. Based on {sign[3]} of their plants and on other teams"])
    return {"kind": "utility", "zone": zone, "site": points_to(sign), "title": f"{store.riot['agents'][agent]['name']} {store.ability(agent, ability)['name']} {where} {zone}", "unit": f"rounds with {store.riot['agents'][agent]['name']}",
            "spot": spot(store, map_, casts, rounds), "answer": use_answer(store, us, map_, side, agent, ability, zone, casts, sign, self_scout), "notes": notes, "pins": []}


def anchor_card(store, map_, h, found, rounds, self_scout):
    _, agent, area = h["feature"]
    who = store.riot["agents"][agent]["name"]
    setup = [c for c in found if c["agent"] == agent and c["cls"] == "placeable" and c["t"] <= habits.SETUP]
    placed = defaultdict(set)
    for c in setup:
        placed[c["round"]].add(store.area(map_, c["x"], c["y"]))
    sites = sorted({z["name"].split(" ")[0] for z in store.riot["maps"][map_]["zones"] if z["name"].endswith(" Site")} - {area})
    empty = {s: sum(s not in areas for areas in placed.values()) for s in sites}
    best = max(sites, key=lambda s: empty[s])
    groups = defaultdict(list)
    for c in setup:
        if store.area(map_, c["x"], c["y"]) == area:
            groups[c["ability"]].append(c)
    spots = sorted((spot(store, map_, max(cluster(g), key=lambda m: len({c["round"] for c in m})), rounds) for g in groups.values()), key=lambda s: -s["used"]["k"])
    text = (f"Set up on {best} in some rounds. Opponents can see {who} is rarely there." if self_scout
            else f"Go {best}: {who} had nothing set up there in {empty[best]} of {len(placed)} rounds.")
    where = "in Mid" if area == "Mid" else f"on {area}"
    return {"kind": "anchor", "zone": f"{area} Site" if area != "Mid" else "Mid", "title": f"{who} plays {where}", "unit": f"rounds with a {who} setup", "spot": None,
            "at": [spots[0]["u"], spots[0]["v"]], "answer": text, "pins": [{k: s[k] for k in ("u", "v", "img", "name", "aim")} for s in spots[:4]],
            "notes": [["Who", names([p["name"] for p in spots[0]["players"][:3]], "and")]] + [[f"Nothing on {s}", f"{n} of {len(placed)} rounds"] for s, n in empty.items()]}


def gun_card(store, team, us, map_, h, f, self_scout):
    weapon = h["feature"][1]
    o, name = operator(store, team, f.but(weapon=weapon)), weapon.title()
    main, early = o["players"][0], o["windows"][0]
    angles = [z for z in early["zones"] if not z["zone"].endswith("Spawn")]
    if not angles:
        return None
    top = angles[0]
    fixed = top["n"] >= 8 and top["pct"] >= 40
    zone = next(z for z in store.riot["maps"][map_]["zones"] if z["name"] == top["zone"])
    places = names([f"{z['zone']} ({z['k']})" for z in angles[:3]], "and")
    if self_scout:
        text = f"Start somewhere other than {top['zone']} in some rounds." if fixed else "Keep moving it. There is no spot opponents can plan for."
    else:
        ours = tools(store, us, map_, VERSUS_OP)
        text = f"Don't peek {top['zone']} early." if fixed else f"It moves around, so don't count on one angle. Seen most at {names([z['zone'] for z in angles[:3]], 'and')}."
        text += f" {'Cross' if f.side == 'defender' else 'Fight it'} with {ours}." if ours else ""
    return {"kind": "operator", "weapon": weapon, "zone": top["zone"], "title": f"{name}, mostly {main['id']}" if main["k"] * 2 >= main["n"] else f"{name}, shared between players",
            "unit": "rounds, pistols left out", "spot": None, "at": list(store.uv(map_, zone["x"], zone["y"])), "answer": text, "pins": [],
            "notes": [["Who", names([f"{p['id']} ({p['k']})" for p in o["players"][:3]], "and")], ["Early positions", places]]}


def side_cards(store, team, us, f):
    """Cards for one map and side, biggest difference to other teams first. f needs both."""
    self_scout, cards = team == us or not us, []
    rows = [habits.tally(habits.seen(store, store.game(g["id"]), team, f.side)) for g in games(store, team, f)]
    can, did = sum((c for c, _ in rows), Counter()), sum((d for _, d in rows), Counter())
    others = store.others(f.map, f.side, team)
    found, rounds, _ = collect(store, team, f)
    seen, agents = set(), Counter()
    for h in habits.standouts(can, did, *others):
        kind, *what = h["feature"]
        level = habits.level(h["gap"])
        if level == "thin" and len(cards) >= WEAK_UNTIL:
            break
        # The same ability one callout further is the same habit.
        same = (kind, what[0], what[1], what[2].split(" ")[0]) if kind == "use" else (kind, what[0])
        if same in seen or (kind != "gun" and agents[what[0]] >= PER_AGENT):
            continue
        if kind == "use":
            card = use_card(store, us, f.map, f.side, h, found, rounds, habits.site_sign(can, did, *others, tuple(what)) if f.side == "attacker" else None, self_scout)
        elif kind == "anchor":
            card = anchor_card(store, f.map, h, found, rounds, self_scout)
        else:
            card = gun_card(store, team, us, f.map, h, f, self_scout)
        if not card:
            continue
        seen.add(same)
        agents[what[0]] += 1
        cards.append({"id": "-".join([f.map, f.side, *h["feature"]]).replace(" ", "-").lower(), "map": f.map, "side": f.side, "rate": rate(h["k"], h["n"]),
                      "others": round(100 * h["others"]), "expect": round(100 * h["expect"]), "level": level, "gap": h["gap"],
                      "maps": sum(d[h["feature"]] > 0 for _, d in rows), "of": sum(c[habits.situation(h["feature"])] > 0 for c, _ in rows), **card})
    return cards


def insights(store, team, us, f, limit=8):
    maps = [f.map] if f.map else list(dict.fromkeys(g["map"] for g in games(store, team, f)))
    sides = [f.side] if f.side else ["defender", "attacker"]
    cards = sorted((c for m in maps for s in sides for c in side_cards(store, team, us, f.but(map=m, side=s))), key=lambda c: -c["gap"])[:limit]
    return {"team": store.name(team), "self": team == us or not us, "cards": cards, "lasting": store.lasting}
