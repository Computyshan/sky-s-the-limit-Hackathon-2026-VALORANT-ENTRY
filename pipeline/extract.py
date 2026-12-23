"""GRID feeds + ability supplements -> data/ (git-ignored).

data/games/<game id>.json  rounds, utility casts and Operator/Odin possession of one map
data/index.json            one summary row per map, used to pick and filter games
data/space.json            where players stand on each map, 1 m cells, all matches pooled
"""
import bisect
import json
import math
import shutil
from collections import Counter, defaultdict
from compression import zstd
from datetime import datetime
from multiprocessing import Pool

from feed import DATA_DIR, OUT, table, valid_games

VALID = valid_games("val")
GUNS = ("operator", "odin")
EARLY = 25  # seconds: the window used to learn which ground each side normally holds


def ts(s):
    return datetime.fromisoformat(s).timestamp()


def metres(p):
    return round(p["x"] / 100, 1), round(p["y"] / 100, 1)


def guns_held(state, game_id):
    held = {}
    for g in state["games"]:
        if g["id"] == game_id:
            for t in g["teams"]:
                for p in t["players"]:
                    items = {i["id"] for i in (p.get("inventory") or {}).get("items", [])}
                    held[p["id"]] = [w for w in GUNS if w in items]
    return held


class Live:
    """Things only visible while the feed runs, for one round."""

    def __init__(self, started):
        self.started, self.live, self.end = started, None, None
        self.before, self.guns, self.eco = {}, {}, {}
        self.tracks, self.dead, self.plant, self.kills = defaultdict(list), {}, None, []


def follow(path):
    """Stream one feed. Returns (last full state per session, rounds by game, occupancy samples)."""
    finals, last, rounds, cur, game = [], None, defaultdict(dict), None, None
    space = Counter()
    with zstd.open(DATA_DIR / path, "rt", encoding="utf-8") as f:
        for line in f:
            env = json.loads(line)
            t = ts(env["occurredAt"])
            for e in env["events"]:
                kind, state = e["type"], e.get("seriesState") or {}
                if kind == "grid-started-feed" and last:
                    finals.append(last)
                    last = cur = None
                if e.get("includesFullState") and state:
                    last = state
                if kind == "game-started-round":
                    game = e["actor"]["id"]
                    cur = rounds[game][e["target"]["id"]] = Live(t)
                if cur is None:
                    continue
                if kind == "round-started-freezetime":
                    cur.before = guns_held(state, game)
                elif kind == "round-ended-freezetime":
                    cur.live, cur.guns = t, guns_held(state, game)
                    for g in state["games"]:
                        if g["id"] == game:
                            cur.eco = {x["id"]: x.get("loadoutValue", 0) for x in g["teams"]}
                elif kind == "game-ended-round":
                    cur.end = t
                if cur.live is None or cur.end is not None:
                    continue
                at = round(t - cur.live, 1)
                for g in state.get("games", []):
                    if g["id"] != game:
                        continue
                    for team in g.get("teams", []):
                        for p in team.get("players", []):
                            pos, pid = p.get("position"), p["id"]
                            if not pos or pid in cur.dead:
                                continue
                            track = cur.tracks[pid]
                            if not track or at - track[-1][0] >= 1:
                                track.append([at, *metres(pos)])
                if kind == "player-completed-plantBomb":
                    pos = (e["actor"]["state"].get("game") or {}).get("position")
                    if pos:
                        cur.plant = [at, *metres(pos)]
                elif kind in ("player-killed-player", "player-selfkilled-player", "player-teamkilled-player"):
                    victim = e["target"]
                    if kind == "player-killed-player":
                        delta = (e["actor"].get("stateDelta") or {}).get("round") or {}
                        a = (e["actor"]["state"].get("game") or {}).get("position")
                        v = (victim["state"].get("game") or {}).get("position")
                        for w in GUNS:
                            if w in (delta.get("weaponKills") or {}) and a and v:
                                cur.kills.append([e["actor"]["id"], w, at, *metres(a), *metres(v)])
                    cur.dead.setdefault(victim["id"], at)
    if last:
        finals.append(last)
    return finals, rounds


def casts(path, games):
    out = defaultdict(list)
    if not path:
        return out
    with zstd.open(DATA_DIR / path, "rt", encoding="utf-8") as f:
        for line in f:
            c = json.loads(line)
            g = games.get(c["game_id"])
            # Casts GRID doesn't list are ones made after the round was decided.
            if not g or not c["in_grid"] or c["quality"] != "ok" or not c["ability"] or c["player_id"] not in g["players"]:
                continue
            t = ts(c["occurred_at"])
            i = bisect.bisect_right(g["starts"], t) - 1
            if i < 0 or t > g["ends"][i]:
                continue
            s = c["interpolated"]
            x, y = metres(s["position"])
            yaw = round(math.degrees(math.atan2(s["view"]["y"], s["view"]["x"])))
            out[g["id"]].append([i, c["player_id"], c["ability"], round(t - g["lives"][i], 1), x, y, yaw])
    return out


def series(row):
    finals, live = follow(row["file"])
    index, space = {}, {}
    for n, state in enumerate(finals, 1):
        for g in state["games"]:
            meta = VALID.get((g["id"], n))
            if not meta or len(g["teams"]) != 2:
                continue
            players = {}
            for t in g["teams"]:
                for p in t["players"]:
                    if p.get("participationStatus") == "active" and p.get("character"):
                        players[p["id"]] = {"name": p["name"], "team": t["id"], "agent": p["character"]["name"], "k": p.get("kills", 0),
                                            "d": p.get("deaths", 0), "a": p.get("killAssistsGiven", 0), "dmg": p.get("damageDealt", 0), "fk": 0}
            rounds, starts, lives, ends = [], [], [], []
            cells = space.setdefault(g["map"]["name"], Counter())
            for s in sorted(g["segments"], key=lambda s: s["sequenceNumber"]):
                seen = live[g["id"]].get(s["id"])
                win = [t for t in s["teams"] if t.get("won")]
                if s.get("type") != "round" or not seen or not seen.live or not seen.end or len(win) != 1 or len(s["teams"]) != 2:
                    continue
                side = {t["id"]: t["side"] for t in s["teams"]}
                for t in s["teams"]:
                    for p in t["players"]:
                        if p.get("firstKill") and p["id"] in players:
                            players[p["id"]]["fk"] += 1
                first = [t["id"] for t in s["teams"] if t.get("firstKill")]
                guns = []
                for pid, held in seen.guns.items():
                    for w in held:
                        if pid in players:
                            guns.append({"p": pid, "w": w, "kept": w in seen.before.get(pid, []), "died": seen.dead.get(pid),
                                         "track": seen.tracks[pid]})
                rounds.append({"n": s["sequenceNumber"], "side": side, "win": win[0]["id"], "type": win[0].get("winType", ""),
                               "first": first[0] if len(first) == 1 else None, "plant": seen.plant, "eco": seen.eco,
                               "len": round(seen.end - seen.live), "guns": guns, "kills": seen.kills})
                starts.append(seen.started), lives.append(seen.live), ends.append(seen.end)
                for pid, track in seen.tracks.items():
                    if pid in players:
                        for at, x, y in track:
                            who = side[players[pid]["team"]][0] if at <= EARLY else "l"
                            cells[f"{math.floor(x)},{math.floor(y)},{who}"] += 1
            if rounds:
                index[g["id"]] = {"id": g["id"], "series": row["series_id"], "date": g.get("startedAt") or row["scheduled_start"],
                                  "event": row["event"], "patch": meta["patch"], "map": g["map"]["name"], "winner": meta["winner_team_id"],
                                  "teams": {t["id"]: [t["name"], t.get("score", 0)] for t in g["teams"]},
                                  "players": players, "rounds": rounds, "starts": starts, "lives": lives, "ends": ends}
    found = casts(row["ability_supplement"], index)
    rows = []
    for g in index.values():
        g["casts"] = found.get(g["id"], [])
        for k in ("starts", "lives", "ends"):
            del g[k]
        (OUT / "games" / f"{g['id']}.json").write_text(json.dumps(g, separators=(",", ":")))
        row_ = {k: g[k] for k in ("id", "series", "date", "event", "patch", "map", "winner", "teams")}
        row_["comps"] = {t: sorted(p["agent"] for p in g["players"].values() if p["team"] == t) for t in g["teams"]}
        row_["rounds"], row_["casts"] = len(g["rounds"]), len(g["casts"])
        row_["guns"] = sum(len(r["guns"]) for r in g["rounds"])
        row_["track"] = sum(len(x["track"]) for r in g["rounds"] for x in r["guns"])
        rows.append(row_)
    return rows, space


if __name__ == "__main__":
    shutil.rmtree(OUT / "games", ignore_errors=True)
    (OUT / "games").mkdir(parents=True)
    index, space = [], defaultdict(Counter)
    with Pool() as pool:
        for rows, cells in pool.imap_unordered(series, table("val/series.csv"), 2):
            index += rows
            for m, c in cells.items():
                space[m].update(c)
    index.sort(key=lambda g: g["date"])
    (OUT / "index.json").write_text(json.dumps(index))
    (OUT / "space.json").write_text(json.dumps(space))
    total = lambda k: sum(g[k] for g in index)
    print(f"{len(index)} of {len(VALID)} valid maps, {total('rounds')} rounds, {total('casts')} casts")
    print(f"{total('guns')} Operator/Odin rounds, {total('track') / max(1, total('guns')):.0f} position samples each")
    print(f"{sum(sum(s for _, s in g['teams'].values()) != g['rounds'] for g in index)} maps where usable rounds differ from the final score")
