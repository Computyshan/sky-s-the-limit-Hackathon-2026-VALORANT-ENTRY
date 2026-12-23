"""Do the habits we show still hold later? data/games -> data/backtest.json

For every team, map and side with enough matches: find habits in the older two thirds with the app's own rules,
then look at the newer third. "Lasted" means the team still did it at least 10 points more often than other teams.
The app shows the result next to each habit. Run it again after changing anything in server/habits.py."""
import json
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import date

from feed import OUT, ROOT

sys.path.insert(0, str(ROOT))
from server import habits  # noqa: E402
from server.store import Store, missing  # noqa: E402

PARTS, CLEAR = 8, 0.10


def part(i):
    """[(level, expected rate, later rate, other teams' rate)] and the same for the simple rule "at least 30% of rounds"."""
    store, found, simple = Store(), [], []
    for team in sorted(store.by_team)[i::PARTS]:
        by_map = defaultdict(list)
        for row in store.by_team[team]:
            by_map[row["map"]].append(row)
        for map_, rows in by_map.items():
            if len(rows) < 6:
                continue
            cut = len(rows) * 2 // 3
            for side in ("attacker", "defender"):
                before, after = ([habits.tally(habits.seen(store, store.game(r["id"]), team, side)) for r in part] for part in (rows[:cut], rows[cut:]))
                (can, did), (can2, did2) = ((sum((c for c, _ in x), Counter()), sum((d for _, d in x), Counter())) for x in (before, after))
                others = store.others(map_, side, team)
                later = lambda f: did2[f] / can2[habits.situation(f)] if can2[habits.situation(f)] >= 8 else None
                for h in habits.standouts(can, did, *others):
                    if (now := later(h["feature"])) is not None:
                        found.append((habits.level(h["gap"]), h["expect"], now, h["others"]))
                for f, k in did.items():
                    n, m = can[habits.situation(f)], others[0][habits.situation(f)]
                    if f[0] == "use" and n >= 12 and m >= 60 and k >= 6 and k / n >= 0.3 and (now := later(f)) is not None:
                        simple.append((k / n, now, others[1][f] / m))
    return found, simple


def lineups(store):
    """Does a team bring the lineup it used last time on that map? Earlier maps of the same match don't count."""
    day, same, agents = lambda g: date.fromisoformat(g["date"][:10]).toordinal(), [], []
    for team, rows in store.by_team.items():
        for i, g in enumerate(rows):
            before = [p for p in rows[:i] if p["map"] == g["map"] and p["series"] != g["series"] and day(g) - day(p) <= 182]
            if len(before) >= 2:
                last, now = set(before[-1]["comps"][team]), set(g["comps"][team])
                same.append(last == now)
                agents.append(len(last & now))
    return {"n": len(same), "same": round(sum(same) / len(same), 3), "agents": round(sum(agents) / len(agents), 2)}


if __name__ == "__main__":
    if problem := missing():
        sys.exit(problem + " first.")
    with ProcessPoolExecutor(PARTS) as pool:
        parts = list(pool.map(part, range(PARTS)))
    found, simple = [r for f, _ in parts for r in f], [r for _, s in parts for r in s]
    mean = lambda x: sum(x) / len(x)
    out = {}
    for name, _ in habits.LEVELS:
        rows = [r for r in found if r[0] == name]
        out[name] = {"n": len(rows), "lasted": round(mean([r[2] - r[3] >= CLEAR for r in rows]), 3)}
        print(f"{name:7} {len(rows):5} habits, lasted {out[name]['lasted']:.0%}, expected in {mean([r[1] for r in rows]):.0%} of rounds, later {mean([r[2] for r in rows]):.0%}, other teams {mean([r[3] for r in rows]):.0%}")
    print(f"for comparison, anything done in 30%+ of rounds: {len(simple)} habits, lasted {mean([r[1] - r[2] >= CLEAR for r in simple]):.0%}")
    out["lineup"] = lineups(Store())
    print("lineup same as last time on the map: {same:.0%} of {n}, {agents} of 5 agents".format(**out["lineup"]))
    (OUT / "backtest.json").write_text(json.dumps(out))
