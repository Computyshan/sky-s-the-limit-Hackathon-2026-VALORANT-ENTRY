"""data/games -> data/baseline.json: how often every team does each thing, per map and side.

Lets the app say "39% here, 16% for other teams", which separates a habit from the normal way to play."""
import json
import sys
from concurrent.futures import ProcessPoolExecutor

from feed import OUT, ROOT

sys.path.insert(0, str(ROOT))
from server import habits  # noqa: E402
from server.store import Store, missing  # noqa: E402

PARTS = 8


def part(i):
    store = Store()
    return habits.everyone(store, store.index[i::PARTS])


if __name__ == "__main__":
    if problem := missing(need=("riot.json", "index.json", "space.json")):
        sys.exit(problem + " first.")
    out = {}
    with ProcessPoolExecutor(PARTS) as pool:
        for some in pool.map(part, range(PARTS)):
            for key, teams in some.items():
                for team, (can, did) in teams.items():
                    mine = out.setdefault(key, {}).setdefault(team, [{}, {}])
                    for box, add in zip(mine, (can, did)):
                        for k, v in add.items():
                            box[k] = box.get(k, 0) + v
    (OUT / "baseline.json").write_text(json.dumps(out, separators=(",", ":")))
    print(f"{len(out)} map sides, {sum(map(len, out.values()))} team entries")
