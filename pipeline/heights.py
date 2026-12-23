"""Ability supplements -> data/heights.json (git-ignored): how high the floor is, everywhere on every map.

Riot's floor plans have no heights, but the supplements record how high each caster was. A player's position is 1 m above the floor
they stand on, which we checked against Riot's own callouts. Pooled over all matches that gives the floor in half metre cells, and
where players stood both on and under something, more than one storey.
"""
import json
import math
from collections import Counter, defaultdict
from compression import zstd
from multiprocessing import Pool
from statistics import median

from PIL import Image

from assets import IMG
from feed import DATA_DIR, OUT, table

CELL = .5       # metres
BODY = 1.0      # from the floor to a player's position
ROOM = 2.2      # a storey needs at least this much headroom, anything lower is a box or a step
STILL = 20      # cm/s up or down: more than this is a jump, a fall or a rope
NONE = -999
AROUND = [(i, j) for i in (-1, 0, 1) for j in (-1, 0, 1) if i or j]


def stood(job):
    """(cell, height in decimetres) -> times seen, by map, for one series."""
    path, maps, scale = job
    out = defaultdict(Counter)
    with zstd.open(DATA_DIR / path, "rt", encoding="utf-8") as f:
        for line in f:
            c = json.loads(line)
            m = maps.get(c["game_id"])
            if not m or c["quality"] != "ok":
                continue
            s = scale[m]
            for frame in (c["frame_before"], c["frame_after"]):   # what was measured, not what was filled in between
                if abs(frame["velocity"]["z"]) > STILL:
                    continue
                p = frame["position"]
                u, v = p["y"] / 100 * s["xm"] + s["xa"], p["x"] / 100 * s["ym"] + s["ya"]
                step = CELL * abs(s["xm"])
                out[m][math.floor(v / step), math.floor(u / step), round((p["z"] / 100 - BODY) * 10)] += 1
    return dict(out)


def storeys(seen):
    """Heights in decimetres -> times seen, to the floors a player can stand on, lowest first."""
    groups = []
    for h in sorted(seen):
        if groups and h - groups[-1][-1] <= 4:
            groups[-1].append(h)
        else:
            groups.append([h])
    total, floors = sum(seen.values()), []
    for g in groups:
        n = sum(seen[h] for h in g)
        if n < max(3, total * .04):
            continue
        level = round(median(h for h in g for _ in range(seen[h])))
        # Too close to stand between: a box next to its own floor. Keep what players were on most.
        if floors and level - floors[-1][0] < ROOM * 10:
            if n > floors[-1][1]:
                floors[-1] = level, n
        else:
            floors.append((level, n))
    return [h for h, _ in floors]


def is_floor(key, size):
    """The cells that are floor on Riot's plan, where gaps and thick white lines are walls."""
    plan = Image.open(IMG / "maps" / f"{key}.png").convert("RGBA")
    w, h = plan.size
    px, out = plan.load(), set()
    for r in range(size):
        for c in range(size):
            spots = [px[min(w - 1, int((c + a) / size * w)), min(h - 1, int((r + b) / size * h))] for a in (.2, .5, .8) for b in (.2, .5, .8)]
            if sum(p[3] >= 128 and min(p[:3]) <= 232 and p[1] - p[0] <= 40 for p in spots) >= 3:
                out.add((r, c))
    return out


def build(seen, inside):
    """Cells with their floors, and the share of the plan that was measured rather than filled in from around it."""
    at = defaultdict(Counter)
    for (r, c, h), n in seen.items():
        at[r, c][h] += n
    floors = {}
    for r, c in inside:
        near = Counter(at.get((r, c), ()))
        if sum(near.values()) < 6:     # too few to trust, so ask the cells around it as well
            for i, j in AROUND:
                near.update(at.get((r + i, c + j), ()))
        if near and (found := storeys(near)):
            floors[r, c] = found
    around = lambda r, c: [floors[r + i, c + j] for i, j in AROUND if (r + i, c + j) in floors]
    # A height nobody near shares is someone on a rope, a ledge or mid air.
    for cell in list(floors):
        near = around(*cell)
        if len(near) >= 3:
            kept = [h for h in floors[cell] if sum(any(abs(h - x) <= 12 for x in f) for f in near) >= 2]
            if kept:
                floors[cell] = kept
            else:
                del floors[cell]
    # Seen only on top here, while the ground carries on underneath right next to it.
    for _ in range(2):
        under = {}
        for cell, f in floors.items():
            low = [x[0] for x in around(*cell) if len(x) > 1 and abs(x[1] - f[0]) <= 8]
            if len(f) == 1 and len(low) >= 2 and f[0] - median(low) >= ROOM * 10:
                under[cell] = [round(median(low)), f[0]]
        floors.update(under)
    share = len(floors) / max(1, len(inside))
    # Fill what is left from its edges, so it never crosses a wall.
    while True:
        new = {}
        for r, c in inside - floors.keys():
            if near := around(r, c):
                new[r, c] = [round(median(f[0] for f in near))]
        if not new:
            return floors, share
        floors.update(new)


def main():
    maps = {g["id"]: g["map"] for g in json.loads((OUT / "index.json").read_text())}
    riot = json.loads((OUT / "riot.json").read_text())["maps"]
    scale = {k: {x: m[x] for x in ("xm", "xa", "ym", "ya")} for k, m in riot.items()}
    jobs = [(r["ability_supplement"], maps, scale) for r in table("val/series.csv") if r["ability_supplement"]]
    seen = defaultdict(Counter)
    with Pool() as pool:
        for part in pool.imap_unordered(stood, jobs, 4):
            for m, cells in part.items():
                seen[m].update(cells)
    out = {}
    for key in sorted(riot):
        size = math.ceil(1 / (CELL * abs(scale[key]["xm"])))
        floors, share = build(seen[key], is_floor(key, size))
        # The lowest floor of the map is 0, because the game's own zero means nothing to a coach.
        heights = sorted(h for f in floors.values() for h in f)
        zero = heights[len(heights) // 100] if heights else 0
        grids = [[NONE] * (size * size) for _ in range(2)]
        for (r, c), f in floors.items():
            for n, h in enumerate((f[0], f[-1]) if len(f) > 1 else f):
                grids[n][r * size + c] = h - zero
        out[key] = {"size": size, "cell": CELL * abs(scale[key]["xm"]), "known": round(share, 2), "low": grids[0], "high": grids[1]}
        print(f"{key}: {share:.0%} measured, {sum(len(f) > 1 for f in floors.values()) / max(1, len(floors)):.0%} with two storeys, {(heights[-1 - len(heights) // 100] - zero) / 10 if heights else 0} m from low to high")
    (OUT / "heights.json").write_text(json.dumps(out, separators=(",", ":")))


if __name__ == "__main__":
    main()
