"""data/games -> data/baseline.json: how often anyone uses each ability from each zone.

Lets the app say "68% here, 35% for all teams", which separates a habit from the normal way to play."""
import json
import sys
from collections import Counter, defaultdict

from feed import OUT, ROOT

sys.path.insert(0, str(ROOT))
from server.store import Store  # noqa: E402

store = Store()
rounds, zones = Counter(), defaultdict(Counter)
for row in store.index:
    g = json.loads((OUT / "games" / f"{row['id']}.json").read_text())
    used = defaultdict(set)
    abilities = defaultdict(set)
    for i, pid, ability, _, x, y, _ in g["casts"]:
        p = g["players"][pid]
        side = g["rounds"][i]["side"][p["team"]]
        key = f"{g['map']}|{side}|{p['agent']}|{ability}"
        used[key, store.zone(g["map"], round(x), round(y))].add((p["team"], i))
        abilities[key].add(p["team"])
    for (key, zone), s in used.items():
        zones[key][zone] += len(s)
    for key, teams in abilities.items():
        side = key.split("|")[1]
        rounds[key] += sum(r["side"][t] == side for t in teams for r in g["rounds"])
(OUT / "baseline.json").write_text(json.dumps({k: {"rounds": n, "zones": zones[k]} for k, n in rounds.items()}))
print(f"baseline for {len(rounds)} map/side/agent/ability combinations")
